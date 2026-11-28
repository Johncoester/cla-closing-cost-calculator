/* Mock implementation of the adapter contract (see auth-adapter.js). Local sample data in
 * localStorage; no network. It mirrors the database access rules so the screens behave like the real thing:
 * reps see only their assigned clients, clients see only themselves and their rep, quotes expire after 30 days.
 *
 * PASSWORDS: the mock never stores or checks one. Any non-empty password signs in a sample account.
 * Only the signed-in user id is kept (localStorage "cla_portal_mock_session"). */
(function () {
  const CLA = (window.CLA = window.CLA || {});
  const KEY = "cla_portal_mock_v1", SKEY = "cla_portal_mock_session", DAY = 86400000;

  CLA.createMockAdapter = function () {
    const load = () => {
      try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.version === 11) return s; } catch (e) {}
      const s = CLA.MOCK_SEED(); localStorage.setItem(KEY, JSON.stringify(s)); return s;
    };
    const save = (s) => localStorage.setItem(KEY, JSON.stringify(s));
    const uid = () => ((crypto.randomUUID && crypto.randomUUID()) || "m" + Date.now() + Math.random().toString(16).slice(2));
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const err = (m) => { throw new Error(m); };
    const lc = (e) => String(e || "").trim().toLowerCase();
    const live = (q) => new Date(q.expiresAt).getTime() > Date.now();       // RLS: expired rows invisible at once
    const isAdminRole = (u) => !!u && (u.role === "super_admin" || u.role === "admin");   // private.is_admin(): may use the admin dashboard
    const isSuper = (u) => !!u && u.role === "super_admin";                                // private.is_super_admin()
    const isRep = (u) => !!u && (u.role === "rep" || (isAdminRole(u) && !!u.isRep));      // same rule as private.is_rep() / profiles.is_rep
    // the same checks the RPCs make (migration 10): an admin may only act on reps and clients; a super admin on anyone
    const isStaff = (u) => !!u && u.status === "active" && ["super_admin", "admin", "rep"].includes(u.role);   // private.is_staff(): by ROLE
    const needAdmin = (s) => { const u = need(s); if (!isAdminRole(u)) err("Admins only."); return u; };
    const needSuper = (s) => { const u = needAdmin(s); if (!isSuper(u)) err("Only a super admin can do that."); return u; };
    // when an invite last went out (migration 20 list_invite_status): the latest resend, else the invitation, else the account's creation (= the invite)
    const inviteSentAt = (s, u) => u.inviteSentAt || ((s.invitations || []).filter((i) => i.email === u.email).map((i) => i.createdAt).sort().pop()) || u.createdAt || null;
    const activeClients = (s, repId) => s.assignments.filter((a) => a.repId === repId && a.active);
    // hand every ACTIVE client of `fromId` to `toId` (history kept: old rows inactive, new rows created), like private.move_rep_clients()
    const moveClients = (s, actor, fromId, toId) => {
      if (!toId || toId === fromId) err("Choose a different rep to take over these clients.");
      const to = s.users.find((x) => x.id === toId);
      if (!to || to.status !== "active" || !isRep(to)) err("The rep who takes over must be an active rep (or an active admin who also works as a rep).");
      const rows = activeClients(s, fromId);
      rows.forEach((a) => {
        a.active = false; const p = s.users.find((x) => x.email === a.clientEmail);
        s.assignments.push({ id: uid(), clientEmail: a.clientEmail, clientUserId: p ? p.id : null, repId: toId, assignedBy: actor.id, active: true, createdAt: new Date().toISOString() });
        log(s, actor.id, "assignment_changed", "assignment", null, { client_email: a.clientEmail, rep_id: toId, active: true, previous: { rep_id: fromId, active: true } });
      });
      return rows.length;
    };
    const lastSuper = (s, t) => t.role === "super_admin" && t.status === "active" && !s.users.some((x) => x.id !== t.id && x.role === "super_admin" && x.status === "active");
    const LAST = "There must always be at least one active super admin."; 
    // pricing tables (migration 16)
    const pricingName = (n) => { const v = String(n == null ? "" : n).trim().replace(/\s+/g, " "); if (!v) err("A pricing table needs a name."); if (v.length > 80) err("The name is too long (80 characters at most)."); return v; };
    const setSummary = (rows) => { const g = (tx, pb) => { const r = rows.find((f) => f.transaction === tx && f.paidBy === pb); return r ? r.amount : null; }; return { states: [...new Set(rows.map((f) => f.state))].sort(), purchase_buyer: g("purchase", "buyer"), purchase_seller: g("purchase", "seller"), refi_borrower: g("refi", "buyer") }; };
    const pricingTable = (s, id) => (s.pricingTables || []).find((t) => t.id === id) || err("No such pricing table.");
    const complete = (p) => !!(p.firstName && p.lastName && (!isRep(p) || p.phone));

    function me(s) {
      const id = localStorage.getItem(SKEY); const p = id && s.users.find((u) => u.id === id);
      return p && p.status === "active" ? p : null;
    }
    function need(s) { return me(s) || err("Please sign in."); }
    const log = (s, actor, action, targetType, targetId, details) =>
      s.audit.unshift({ id: uid(), at: new Date().toISOString(), actorId: actor, action, targetType, targetId, details: details || {} });
    const repOf = (s, clientId) => { const a = s.assignments.find((x) => x.active && x.clientUserId === clientId); const r = a && s.users.find((u) => u.id === a.repId && u.status === "active" && isRep(u)); return r || null; };
    const myClientIds = (s, repId) => s.assignments.filter((a) => a.active && a.repId === repId && a.clientUserId).map((a) => a.clientUserId);
    const dto = (p) => { const o = clone(p); delete o.lastSignInAt; delete o.inviteSentAt; o.cellPhone = o.cellPhone || null; o.isRep = isRep(p); o.isComplete = complete(p); return o; };
    // same rule as the database trigger: blank -> null, valid US -> +1XXXXXXXXXX, anything else -> error
    const cellOrNull = (v) => { const n = CLA.normalizePhone(v); if (n === null) err(CLA.PHONE_MSG); return n || null; };

    // quotes visible to `u` (same rules as the quotes RLS policies)
    function visibleQuotes(s, u) {
      const mine = myClientIds(s, u.id);
      return s.quotes.filter((q) => live(q) && (
        isAdminRole(u) ? true :
        (q.ownerId === u.id && !q.deletedAt) || (isRep(u) && mine.includes(q.ownerId) && !q.deletedAt)));   // an admin sees everything; a rep (or admin acting as a rep) their clients
    }
    const qdto = (q) => { const o = clone(q); delete o.deletedAt; return o; };
    function snapToQuote(s, u, snap, base) {
      const q = Object.assign(base || {}, {
        quoteType: snap.quoteType, label: snap.label || null, state: snap.state || null, county: snap.county || null,
        propertyAddress: snap.propertyAddress || null, price: snap.price == null ? null : +snap.price,
        inputs: clone(snap.inputs || {}), results: clone(snap.results || {}), feeVersion: snap.feeVersion || null });
      if (!base) {
        const now = Date.now(); const rep = isRep(u) ? u : repOf(s, u.id);
        Object.assign(q, { id: uid(), ownerId: u.id, repId: rep ? rep.id : null, createdAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 30 * DAY).toISOString(), deletedAt: null });
      }
      return q;
    }

    const A = {
      mode: "mock",
      async getSession() { const u = me(load()); return u ? { userId: u.id, email: u.email } : null; },
      async signIn(email, password) {
        const s = load(); const u = s.users.find((x) => x.email === lc(email));
        if (!password) err("Enter your password.");
        if (!u || u.status !== "active") err("Invalid email or password.");   // same message for unknown and disabled
        u.lastSignInAt = new Date().toISOString(); save(s);   // like auth.users.last_sign_in_at
        localStorage.setItem(SKEY, u.id); return { userId: u.id, email: u.email };
      },
      async signOut() { localStorage.removeItem(SKEY); },
      async requestPasswordReset(email) { /* always "succeeds" so the screen never reveals which emails exist */ return true; },
      async hasRecoverySession() { return true; },
      async updatePassword(pw) { if (!pw || pw.length < 12) err("Password is too short."); return true; },   // nothing is stored

      async getMyProfile() { const s = load(); return dto(need(s)); },
      async updateMyProfile(patch) {
        const s = load(), u = need(s);
        for (const k of ["firstName", "lastName", "phone", "companyName", "companyPhone", "companyAddress", "companyWebsite", "licenseOrNmls"]) {
          if (k in patch) u[k] = patch[k] == null || patch[k] === "" ? (k === "firstName" || k === "lastName" ? "" : null) : String(patch[k]).slice(0, 300);
        }
        if ("cellPhone" in patch) u.cellPhone = cellOrNull(patch.cellPhone);   // owner edits own cell only (u = signed-in user)
        save(s); return dto(u);
      },
      async acceptTerms() { const s = load(), u = need(s); u.termsAcceptedAt = new Date().toISOString(); save(s); },
      async uploadAvatar(file) {
        const bad = await CLA.validatePhoto(file); if (bad) err(bad);
        const blob = await CLA.prepareAvatar(file);
        const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
        const s = load(), u = need(s); s.photos[u.id] = url; u.avatarPath = u.id + "/avatar";
        log(s, u.id, "photo_changed", "photo", null, { mime_type: file.type, size_bytes: blob.size }); save(s); return dto(u);
      },
      async removeAvatar() { const s = load(), u = need(s); delete s.photos[u.id]; u.avatarPath = null; log(s, u.id, "photo_removed", "photo", null, {}); save(s); return dto(u); },
      async getAvatarUrl(p) {
        if (!p || !p.avatarPath) return null; const s = load(), u = me(s);
        if (!u) return null;
        const ok = u.id === p.id || isAdminRole(u) || (repOf(s, p.id) || {}).id === u.id || (repOf(s, u.id) || {}).id === p.id;
        return ok ? s.photos[p.id] || null : null;
      },
      async getMyRep() {
        const s = load(), u = need(s), r = repOf(s, u.id); if (!r) return null;
        return { id: r.id, firstName: r.firstName, lastName: r.lastName, phone: r.phone, cellPhone: r.cellPhone || null, email: r.email, avatarPath: r.avatarPath };
      },

      async saveQuote(snap) { const s = load(), u = need(s); const q = snapToQuote(s, u, snap); s.quotes.unshift(q); save(s); return qdto(q); },
      async updateQuote(id, snap) {
        const s = load(), u = need(s); const q = s.quotes.find((x) => x.id === id && x.ownerId === u.id && !x.deletedAt && live(x));
        if (!q) err("That quote is no longer available."); snapToQuote(s, u, snap, q); save(s); return qdto(q);   // expiry is NOT extended
      },
      async listMyQuotes() { const s = load(), u = need(s); return visibleQuotes(s, u).filter((q) => q.ownerId === u.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(qdto); },
      async getQuote(id) { const s = load(), u = need(s); const q = visibleQuotes(s, u).find((x) => x.id === id); return q ? qdto(q) : null; },
      async deleteQuote(id) {
        const s = load(), u = need(s); const q = s.quotes.find((x) => x.id === id && x.ownerId === u.id && !x.deletedAt && live(x));
        if (!q) err("No such quote."); q.deletedAt = new Date().toISOString(); log(s, u.id, "quote_deleted", "quote", id, { owner_id: u.id }); save(s);
      },

      async listMyClients() {
        const s = load(), u = need(s); if (!isRep(u)) err("Reps only.");
        return s.assignments.filter((a) => a.active && a.repId === u.id).map((a) => {
          const p = a.clientUserId && s.users.find((x) => x.id === a.clientUserId);
          const qs = p ? visibleQuotes(s, u).filter((q) => q.ownerId === p.id) : [];
          const inv = !p && s.invitations.find((i) => i.email === a.clientEmail);   // RLS: a rep reads pending invitations of clients assigned to them
          return { email: a.clientEmail, profile: p ? dto(p) : null, pending: !p, cellPhone: p ? p.cellPhone || null : (inv && inv.cellPhone) || null,
            firstName: p ? p.firstName : (inv && inv.firstName) || null, lastName: p ? p.lastName : (inv && inv.lastName) || null, companyName: p ? p.companyName : (inv && inv.companyName) || null, quoteCount: qs.length,
            lastQuoteAt: qs.length ? qs.map((q) => q.createdAt).sort().pop() : null,
            // migration 20 (list_invite_status): has this client ever signed in, and when did an invite last go out (undefined = unknown)
            signedIn: p ? (p.lastSignInAt === undefined ? undefined : p.lastSignInAt !== null) : undefined, inviteSentAt: p ? inviteSentAt(s, p) : null };
        });
      },
      async listQuotesForClient(clientId) { const s = load(), u = need(s); return visibleQuotes(s, u).filter((q) => q.ownerId === clientId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(qdto); },
      async inviteClient(email, opts) {
        const s = load(), u = need(s); if (!isRep(u)) err("Reps only.");
        return invite(s, u, { email, role: "client", repId: u.id, cellPhone: opts && opts.cellPhone }, true);   // asRep: rep rules even for an admin+rep (never takes over another rep's client)
      },

      async adminListUsers() { const s = load(); needAdmin(s); return s.users.map((u) => Object.assign(dto(u), { lastSignInAt: u.lastSignInAt, inviteSentAt: inviteSentAt(s, u) })); },   // lastSignInAt: ISO or null = never signed in (like auth.users.last_sign_in_at via migration 15)
      async adminListAssignments() { const s = load(); needAdmin(s); return clone(s.assignments); },
      async adminListQuotes() { const s = load(), u = needAdmin(s); return visibleQuotes(s, u).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((q) => Object.assign(qdto(q), { deleted: !!q.deletedAt })); },
      // resend an invite (migration 20 + resend-invite Edge Function rules): admins / super admins: anyone; a rep: only their own ACTIVE client;
      // never someone who has signed in or is disabled; not twice within 60 seconds. Demo mode sends nothing.
      async resendInvite(id) {
        const s = load(), u = need(s), t = s.users.find((x) => x.id === id);
        if (!isAdminRole(u) && !(isRep(u) && t && t.role === "client" && s.assignments.some((a) => a.active && a.repId === u.id && (a.clientUserId === t.id || a.clientEmail === t.email))))
          err("You can only resend an invite to your own clients.");
        if (!t) err("no such user");
        if (t.status !== "active") err("This person is disabled. Re-enable them first.");
        if (t.lastSignInAt) err('This person has already signed in. They can use "Forgot password" on the sign-in page.');
        const last = inviteSentAt(s, t); if (last && Date.now() - new Date(last).getTime() < 60000) err("An invite was sent less than a minute ago. Wait a minute before sending another.");
        t.inviteSentAt = new Date().toISOString(); t.inviteResends = (t.inviteResends || 0) + 1;
        log(s, u.id, "invite_resent", "profile", t.id, { email: t.email, role: t.role, resend_count: t.inviteResends, as: isAdminRole(u) ? "admin" : "rep" }); save(s);
        return { ok: true, via: "invite", sentAt: t.inviteSentAt, mockNote: "Demo mode: no email is sent." };
      },
      async adminInvite(o) { const s = load(), u = needAdmin(s); return invite(s, u, o); },
      // Upload clients (migration 21 + invite-clients-bulk): admins / super admins only. Demo mode sends no email.
      async adminInviteClients(rows) {
        const s = load(), u = needAdmin(s);
        if (!Array.isArray(rows) || !rows.length) err("Add at least one client row.");
        const preview = CLA.classifyClientUpload(rows, s.users);
        if (preview.error) err(preview.error);
        s.bulkInviteSends = s.bulkInviteSends || [];
        const hourAgo = Date.now() - 3600000;
        let remaining = Math.max(0, 50 - s.bulkInviteSends.filter((x) => new Date(x.at).getTime() > hourAgo).length);
        const out = []; let invited = 0, skipped = 0, rejected = 0, held = 0, failed = 0, stoppedReason = null;
        const row = (r, extra) => Object.assign({ index: r.index, email: r.email || "", firstName: r.firstName || "", lastName: r.lastName || "", company: r.company || "", cellPhone: r.cellPhone || null, repEmail: r.repEmail || "", status: r.status, reason: r.reason || null }, extra || {});
        for (const r of preview.rows) {
          if (r.status === "skip") { skipped++; out.push(row(r)); continue; }
          if (r.status !== "invite") { rejected++; out.push(row(r)); continue; }
          if (stoppedReason || remaining <= 0) {
            held++; if (!stoppedReason) stoppedReason = "hourly_cap";
            out.push(row(r, { status: "held", reason: "Hourly invite limit reached. Wait before sending more." })); continue;
          }
          try {
            invite(s, u, { email: r.email, role: "client", repId: r.repId, cellPhone: r.cellRaw || r.cellPhone, firstName: r.firstName, lastName: r.lastName, companyName: r.company });
          } catch (ex) {
            if (/already has an account/i.test(ex.message)) { skipped++; out.push(row(r, { status: "skip", reason: "This email already has an account." })); continue; }
            failed++; out.push(row(r, { status: "failed", reason: ex.message })); continue;
          }
          s.bulkInviteSends.push({ at: new Date().toISOString(), email: r.email, by: u.id });
          remaining = Math.max(0, remaining - 1); invited++; out.push(row(r, { status: "invited", reason: null }));
        }
        return { ok: true, invited, skipped, rejected, held, failed, remainingHour: remaining, stoppedReason, rows: out, mockNote: "Demo mode: no email is sent." };
      },
      // Upload CLA fees (migration 22, 23): an admin's upload goes live at once (migration 23, John 11/28: no approval step).
      async getClaFees() {   // public: what the calculator overlays on the sheet (no notes)
        const s = load(), live = s.claFeesLive || [], states = [...new Set(live.map((r) => r.state))].sort();
        return { states: states.map((st) => ({ state: st, approvedAt: live.filter((r) => r.state === st).map((r) => r.approvedAt).sort().pop() })),
          rows: live.map((r) => ({ state: r.state, active: r.active, feeName: r.feeName, transaction: r.transaction, amount: r.amount, paidBy: r.paidBy, leSection: r.leSection, defaultOn: r.defaultOn })) };
      },
      async adminListLiveClaFees() { const s = load(); needAdmin(s); return clone(s.claFeesLive || []); },
      async adminListClaFeeBatches() { const s = load(); needAdmin(s); return clone((s.claFeeBatches || []).map((b) => Object.assign({}, b, { rows: undefined }))).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); },
      async adminGetClaFeeBatchRows(id) { const s = load(); needAdmin(s); const b = (s.claFeeBatches || []).find((x) => x.id === id) || err("No such upload."); return clone(b.rows); },
      async adminSubmitClaFeeBatch(o) {
        const s = load(), u = needAdmin(s), raw = (o && o.rows) || [];
        if (!raw.length) err("The file has no fee rows.");
        if (raw.length > CLA.FEE_UPLOAD_MAX) err("Upload at most " + CLA.FEE_UPLOAD_MAX + " fee rows at a time.");
        const v = CLA.validateFeeRows(raw.map((r) => ({ Active: r.active, State: r.state, "Fee Name": r.fee_name, Transaction: r.transaction, Amount: r.amount, "Paid By": r.paid_by, "LE Section": r.le_section, "Default On": r.default_on, Notes: r.notes })));
        if (v.errorCount) err("Nothing was saved. Fix these rows: " + v.rows.filter((r) => r.errors.length).slice(0, 10).map((r) => "Row " + r.line + ": " + r.errors[0]).join(" "));
        s.claFeeBatches = s.claFeeBatches || [];
        if (s.claFeeBatches.filter((b) => b.createdBy === u.id && Date.now() - new Date(b.createdAt).getTime() < 3600000).length >= 20) err("Upload limit reached (20 per hour). Wait before uploading again.");
        const busy = [...new Set(s.claFeeBatches.filter((b) => b.status === "pending").flatMap((b) => b.states))].filter((st) => v.states.includes(st)).sort();
        if (busy.length) err("There is already an upload waiting for approval for " + busy.join(", ") + ". Approve, reject or withdraw it first.");
        const b = { id: uid(), status: "pending", fileName: (o.fileName || "").slice(0, 200) || null, note: (o.note || "").trim().slice(0, 500) || null, states: v.states, rowCount: v.rows.length,
          createdBy: u.id, createdAt: new Date().toISOString(), decidedBy: null, decidedAt: null, decisionNote: null,
          rows: v.rows.map((r) => ({ line: r.line, active: r.active, state: r.state, feeName: r.feeName, transaction: r.transaction, amount: r.amount, paidBy: r.paidBy, leSection: r.leSection, defaultOn: r.defaultOn, notes: r.notes || null })) };
        s.claFeeBatches.push(b); log(s, u.id, "cla_fees_changed", "cla_fee_batch", b.id, { op: "submit", states: b.states, rows: b.rowCount, file_name: b.fileName }); save(s);
        decideFees(s, u, b.id, "approved", "Live on upload (no approval step since 11/28).");   // migration 23: an upload goes live at once
        return { id: b.id };
      },
      async adminWithdrawClaFeeBatch(id, note) { const s = load(), u = needAdmin(s); decideFees(s, u, id, "withdrawn", note); },
      async superApproveClaFeeBatch(id, note) { const s = load(), u = needAdmin(s); if (!isSuper(u)) err("Only a super admin can approve fee uploads."); decideFees(s, u, id, "approved", note); },
      async superRejectClaFeeBatch(id, note) { const s = load(), u = needAdmin(s); if (!isSuper(u)) err("Only a super admin can reject fee uploads."); decideFees(s, u, id, "rejected", note); },
      async adminSetIsRep(id, on, reassignTo) {
        const s = load(), u = needSuper(s);   // super admin only, for admins and super admins (an admin cannot switch anyone, not even themselves)
        const t = s.users.find((x) => x.id === id) || err("No such user.");
        if (!isAdminRole(t)) err("Only an admin or super admin can be switched: reps are always reps and clients never are.");
        if (on && !t.email.endsWith("@clatitle.com")) err("Reps must use an @clatitle.com email.");
        if (!!t.isRep === !!on) return;
        const n = activeClients(s, id).length; let moved = 0;
        if (!on && n) {
          if (!reassignTo) err("Reassign this person's " + n + " active client(s) before switching rep access off: choose another rep to take them over.");
          moved = moveClients(s, u, id, reassignTo);   // same transaction as the switch (the mock saves once at the end; a refusal above leaves nothing changed)
        }
        t.isRep = !!on; log(s, u.id, "rep_flag_changed", "profile", id, Object.assign({ before: !on, after: !!on }, moved ? { clients_moved: moved, moved_to: reassignTo } : {})); save(s);
      },
      async adminSetStatus(id, status) {
        const s = load(), u = needAdmin(s); if (id === u.id) err("You cannot disable yourself.");
        const t = s.users.find((x) => x.id === id) || err("No such user.");
        if (!isSuper(u) && t.role === "super_admin") err("Only a super admin can disable or re-enable a super admin.");
        if (status === "disabled" && lastSuper(s, t)) err(LAST);
        const before = t.status; t.status = status;
        log(s, u.id, status === "disabled" ? "user_disabled" : "user_enabled", "profile", id, { before, after: status }); save(s);
      },
      // delete a DISABLED user for good (migration 18, admin_delete_user + the delete-user function). Same rules, same order of checks, same answer.
      async adminDeleteUser(id, confirmEmail, reassignTo) {
        const s = load(), u = needAdmin(s); if (!id) err("User is required.");
        if (id === u.id) err("You cannot delete yourself.");
        const t = s.users.find((x) => x.id === id) || err("No such user.");
        if (!isSuper(u) && t.role === "super_admin") err("Only a super admin can delete a super admin.");
        if (t.status !== "disabled") err("Disable this person first: only a disabled user can be deleted.");
        if (lc(confirmEmail) !== t.email) err("The email you typed does not match this person's email.");
        const n = activeClients(s, id).length; let moved = 0;
        if (n) {
          if (!reassignTo) err("This person still has " + n + " active client(s): choose another rep to take them over.");
          moved = moveClients(s, u, id, reassignTo);
        }
        const mine = s.quotes.filter((q) => q.ownerId === id), detached = s.quotes.filter((q) => q.repId === id && q.ownerId !== id);
        const fb = (s.feedback || []).filter((f) => f.userId === id), had = !!s.photos[id];
        const pm = (s.pricingMembers || []).find((m) => m.email === t.email), pt = pm && (s.pricingTables || []).find((x) => x.id === pm.tableId);
        s.assignments = s.assignments.filter((a) => a.repId !== id && a.clientEmail !== t.email && a.clientUserId !== id);
        s.invitations = s.invitations.filter((i) => i.email !== t.email); s.pricingMembers = (s.pricingMembers || []).filter((m) => m.email !== t.email);
        log(s, u.id, "user_deleted", "profile", id, { email: t.email, role: t.role, name: CLA.fullName(t), was_rep: isRep(t), deleted_by_email: u.email, quotes_deleted: mine.length, quotes_detached: detached.length,
          clients_moved: moved, moved_to: moved ? reassignTo : null, feedback_kept: fb.length, photo: had, pricing_table: pt ? pt.name : null });
        // what the cascades and "set null" foreign keys do
        s.quotes = s.quotes.filter((q) => q.ownerId !== id); detached.forEach((q) => { q.repId = null; });
        fb.forEach((f) => { f.userId = null; }); delete s.photos[id];
        s.assignments.forEach((a) => { if (a.assignedBy === id) a.assignedBy = null; }); s.invitations.forEach((i) => { if (i.invitedBy === id) i.invitedBy = null; });
        s.users.forEach((x) => { if (x.invitedBy === id) x.invitedBy = null; });
        s.users = s.users.filter((x) => x.id !== id); save(s);
        return { email: t.email, role: t.role, quotes_deleted: mine.length, quotes_detached: detached.length, clients_moved: moved, feedback_kept: fb.length, photo: had };
      },
      async adminSetRole(id, role, reassignTo) {
        const s = load(), u = needAdmin(s); if (id === u.id) err("You cannot change your own role.");
        const t = s.users.find((x) => x.id === id) || err("No such user.");
        if (!isSuper(u)) {
          if (t.role === "super_admin") err("Only a super admin can change the role of a super admin.");
          if (!(role === "rep" || role === "client")) err("Only a super admin can make someone an admin or super admin.");
        }
        if (role !== "super_admin" && lastSuper(s, t)) err(LAST);
        if (role === "rep" && !t.email.endsWith("@clatitle.com")) err("Reps must use an @clatitle.com email.");
        // clients: someone who stops being able to be a rep must hand their ACTIVE clients to a successor (same rule as admin_set_role, migration 12)
        const capableAfter = role === "rep" || ((role === "admin" || role === "super_admin") && !!t.isRep), n = activeClients(s, id).length; let moved = 0;
        if (n && !capableAfter) {
          if (!reassignTo) err("This person has " + n + " active client(s): choose another rep to take them over before making this person a client.");
          moved = moveClients(s, u, id, reassignTo);
        }
        const before = t.role; t.role = role; if (role === "rep") t.isRep = true; else if (role === "client") t.isRep = false;   // same as the database trigger
        log(s, u.id, "role_changed", "profile", id, Object.assign({ before, after: role }, moved ? { clients_moved: moved, moved_to: reassignTo } : {})); save(s);
      },
      async adminReassign(email, repId) {
        const s = load(), u = needAdmin(s); const e = lc(email);
        const rep = s.users.find((x) => x.id === repId && isRep(x)) || err("Pick a rep.");
        s.assignments.filter((a) => a.clientEmail === e && a.active).forEach((a) => (a.active = false));
        const p = s.users.find((x) => x.email === e);
        s.assignments.push({ id: uid(), clientEmail: e, clientUserId: p ? p.id : null, repId: rep.id, active: true, createdAt: new Date().toISOString() });
        log(s, u.id, "assignment_changed", "assignment", null, { client_email: e, rep_id: rep.id }); save(s);
      },
      // ---- staff feedback (migration 13). Same rules as submit_feedback / admin_set_feedback_status / the RLS on public.feedback. ----
      // guided tour (migration 14): the current user only; the first time wins
      async markTourSeen() { const s = load(), u = need(s); if (!u.tourSeenAt) { u.tourSeenAt = new Date().toISOString(); save(s); } },
      async submitFeedback(o) {
        const s = load(), u = need(s); if (!isStaff(u)) err("Not allowed.");
        const category = String((o && o.category) || "").trim().toLowerCase(), message = String((o && o.message) || "").trim();
        if (!["bug", "idea", "question", "other"].includes(category)) err("Category must be bug, idea, question or other.");
        if (!message) err("Message is required.");
        if (message.length > 2000) err("Message is too long (2000 characters at most).");
        const page = String((o && o.page) || "").split("#")[0].split("?")[0].trim().slice(0, 200) || null;   // path only
        s.feedback = s.feedback || [];
        const mine = s.feedback.filter((f) => f.userId === u.id), now = Date.now();
        if (mine.filter((f) => now - new Date(f.createdAt).getTime() < 3600000).length >= 10 || mine.filter((f) => now - new Date(f.createdAt).getTime() < DAY).length >= 40)
          err("You have sent a lot of feedback recently: please try again later.");
        const f = { id: uid(), createdAt: new Date().toISOString(), userId: u.id, roleAtSubmit: u.role, category, message, pagePath: page, status: "new", notifiedAt: null, decidedAt: null, decidedNote: null, shippedAt: null, shippedNote: null, seenStatus: null };
        s.feedback.unshift(f); log(s, u.id, "feedback_submitted", "feedback", f.id, { category }); save(s); return { id: f.id };
      },
      async listMyFeedback() { const s = load(), u = need(s); if (!isStaff(u)) return []; return clone((s.feedback || []).filter((f) => f.userId === u.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))); },
      async adminListFeedback() { const s = load(), u = needAdmin(s); return clone((s.feedback || []).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))); },
      async adminSetFeedbackStatus(id, status, note) {
        const s = load(), u = needSuper(s);
        if (!["approved", "dismissed"].includes(status)) err("Status must be approved or dismissed.");
        const n = String(note || "").trim() || null; if (n && n.length > 1000) err("Note is too long (1000 characters at most).");
        const f = (s.feedback || []).find((x) => x.id === id) || err("No such feedback.");
        if (f.status === "shipped") err("This item is already shipped.");
        const before = f.status; if (before !== status || (f.decidedNote || null) !== n) f.seenStatus = null;   // a changed decision or note shows as new to the sender again
        f.status = status; f.decidedAt = new Date().toISOString(); f.decidedNote = n;
        log(s, u.id, "feedback_decided", "feedback", id, { before, after: status }); save(s);
      },
      // feedback status updates (migration 17): same rules as admin_mark_feedback_shipped() and mark_my_feedback_seen()
      async adminMarkFeedbackShipped(id, note) {
        const s = load(), u = needSuper(s); const n = String(note || "").trim() || null; if (n && n.length > 500) err("Note is too long (500 characters at most).");
        const f = (s.feedback || []).find((x) => x.id === id) || err("No such feedback.");
        if (f.status !== "approved") err("Only an approved item can be marked shipped.");
        f.status = "shipped"; f.shippedAt = new Date().toISOString(); f.shippedNote = n; f.seenStatus = null;
        log(s, u.id, "feedback_shipped", "feedback", id, { before: "approved", after: "shipped" }); save(s);
      },
      async markMyFeedbackSeen(id) {
        const s = load(), u = need(s); if (!isStaff(u)) err("Not allowed.");
        let n = 0; (s.feedback || []).forEach((f) => { if (f.userId === u.id && (!id || f.id === id) && (f.seenStatus || null) !== f.status) { f.seenStatus = f.status; n++; } });
        if (n) save(s); return n;
      },
      // ---- named PRICING TABLES for the settlement fee (migration 16: pricing_tables, pricing_table_fees, pricing_table_members) ----
      // Same rules as the RLS, the admin RPCs, private.pricing_rep_for() / pricing_table_for() and get_my_fee_overrides().
      // Precedence (private.pricing_table_for() in the database): 1) the person's OWN email is a member of a table (a rep, an admin who also reps, or a client),
      // 2) else the table of their assigned rep (a rep is their own rep; a client's rep is their active assignment), 3) else standard fees.
      // (To make clients pay standard fees, change the `repUser` line below, and private.pricing_rep_for() in the database.)
      async getMyFeeOverrides() {
        const s = load(), u = need(s), members = s.pricingMembers || [], byEmail = (p) => p && members.find((x) => x.email === lc(p.email));
        const repUser = isRep(u) ? u : u.role === "client" ? repOf(s, u.id) : null;
        const m = (u.status === "active" && (isRep(u) || u.role === "client") && byEmail(u)) || byEmail(repUser);
        const rows = clone((s.pricingFees || []).filter((f) => m && f.tableId === m.tableId)), out = rows.map((f) => ({ state: f.state, transaction: f.transaction, paidBy: f.paidBy, amount: f.amount }));
        // a state with its OWN set beats the all-states set as a whole: a line its set leaves empty is the STANDARD fee (amount null = "no override"), not the all-states fee
        for (const st of [...new Set(rows.filter((f) => f.state !== "*").map((f) => f.state))])
          for (const a of rows.filter((f) => f.state === "*")) if (!rows.some((f) => f.state === st && f.transaction === a.transaction && f.paidBy === a.paidBy)) out.push({ state: st, transaction: a.transaction, paidBy: a.paidBy, amount: null });
        return out;
      },
      async adminListPricingTables() { const s = load(); needAdmin(s); return clone({ tables: s.pricingTables || [], fees: s.pricingFees || [], members: s.pricingMembers || [] }); },
      async adminCreatePricingTable(name) {
        const s = load(), u = needAdmin(s), n = pricingName(name); s.pricingTables = s.pricingTables || [];
        if (s.pricingTables.some((t) => t.name.toLowerCase() === n.toLowerCase())) err('A pricing table named "' + n + '" already exists.');
        const now = new Date().toISOString(), t = { id: uid(), name: n, createdBy: u.id, createdAt: now, updatedAt: now };
        s.pricingTables.push(t); log(s, u.id, "pricing_table_changed", "pricing_table", t.id, { op: "create", name: n }); save(s); return { id: t.id };
      },
      async adminRenamePricingTable(id, name) {
        const s = load(), u = needAdmin(s), t = pricingTable(s, id), n = pricingName(name);
        if ((s.pricingTables || []).some((x) => x.id !== id && x.name.toLowerCase() === n.toLowerCase())) err('A pricing table named "' + n + '" already exists.');
        if (n === t.name) return; const old = t.name; t.name = n; t.updatedAt = new Date().toISOString();
        log(s, u.id, "pricing_table_changed", "pricing_table", id, { op: "rename", before: old, after: n }); save(s);
      },
      // deleting a table deletes its fees and member list: those people are back on the standard fees
      async adminDeletePricingTable(id) {
        const s = load(), u = needAdmin(s), t = pricingTable(s, id);
        const nf = new Set((s.pricingFees || []).filter((f) => f.tableId === id).map((f) => f.setId)).size, nm = (s.pricingMembers || []).filter((m) => m.tableId === id).length;
        s.pricingTables = s.pricingTables.filter((x) => x.id !== id); s.pricingFees = (s.pricingFees || []).filter((f) => f.tableId !== id); s.pricingMembers = (s.pricingMembers || []).filter((m) => m.tableId !== id);
        log(s, u.id, "pricing_table_changed", "pricing_table", id, { op: "delete", name: t.name, fees_removed: nf, members_released: nm }); save(s);
      },
      // FEE SETS: a selection of states (MD / VA / DC / FL, or "*" = all states = the fallback for states with no set of their own) + up to three settlement
      // amounts (purchase buyer, purchase seller, refinance borrower; null / empty = standard). Stored as one row per state per line (setId groups them).
      // o = {tableId, setId (null = add, else edit), states: ["MD","VA"], purchaseBuyer, purchaseSeller, refiBorrower, move}. Returns {id}.
      // A state may be in only ONE set of a table: one that is in another set throws 'MD is already in another fee set of "<table>" (MD, VA)' unless o.move.
      async adminSavePricingFeeSet(o) {
        const s = load(), u = needAdmin(s); o = o || {}; const t = pricingTable(s, o.tableId); s.pricingFees = s.pricingFees || [];
        const sts = [...new Set((Array.isArray(o.states) ? o.states : []).map((x) => String(x == null ? "" : x).trim().toUpperCase()).filter(Boolean))].sort();
        if (!sts.length) err("Pick at least one state (or all states).");
        if (sts.some((x) => !["*", "MD", "VA", "DC", "FL"].includes(x))) err("States must be MD, VA, DC, FL or all states.");
        if (sts.includes("*") && sts.length > 1) err("All states cannot be combined with single states (it is the fallback for states with no set of their own).");
        const amt = (v) => { if (v === "" || v === null || v === undefined) return null; const raw = typeof v === "string" ? v.replace(/[$,\s]/g, "") : v; if (raw === "") return null;
          const n = Number(raw); if (!isFinite(n) || n < 0 || n > 99999.99) err("Amount must be between $0 and $99,999.99."); return Math.round(n * 100) / 100; };
        const amts = [amt(o.purchaseBuyer), amt(o.purchaseSeller), amt(o.refiBorrower)];
        if (amts.every((x) => x === null)) err("Enter at least one fee (empty boxes keep the standard fee).");
        const mine = o.setId ? s.pricingFees.filter((f) => f.tableId === t.id && f.setId === o.setId) : [];
        if (o.setId && !mine.length) err("No such fee set.");
        const sid = o.setId || uid(), moved = [];
        for (const st of sts) {
          const other = s.pricingFees.find((f) => f.tableId === t.id && f.state === st && f.setId !== sid); if (!other) continue;
          if (!o.move) err(st + ' is already in another fee set of "' + t.name + '" (' + [...new Set(s.pricingFees.filter((f) => f.tableId === t.id && f.setId === other.setId).map((f) => f.state))].sort().join(", ") + ").");
          moved.push(st);
        }
        const before = o.setId ? setSummary(mine) : null;
        s.pricingFees = s.pricingFees.filter((f) => !(f.tableId === t.id && ((moved.includes(f.state) && f.setId !== sid) || f.setId === sid)));
        const slots = [["purchase", "buyer"], ["purchase", "seller"], ["refi", "buyer"]], now = new Date().toISOString();
        for (const st of sts) slots.forEach(([tx, pb], i) => { if (amts[i] !== null) s.pricingFees.push({ id: uid(), tableId: t.id, setId: sid, state: st, transaction: tx, paidBy: pb, amount: amts[i], updatedAt: now, updatedBy: u.id }); });
        log(s, u.id, "pricing_table_changed", "pricing_table", t.id, { op: o.setId ? "fee_set_edit" : "fee_set_add", table: t.name, fee: "settlement", set_id: sid, states: sts, before, after: { states: sts, purchase_buyer: amts[0], purchase_seller: amts[1], refi_borrower: amts[2] }, moved_states: moved });
        save(s); return { id: sid };
      },
      // Remove a whole fee set: its states go back to the table's all-states set if it has one, else to the standard fee. A missing set is a quiet no-op.
      async adminRemovePricingFeeSet(tableId, setId) {
        const s = load(), u = needAdmin(s), t = pricingTable(s, tableId), mine = (s.pricingFees || []).filter((f) => f.tableId === t.id && f.setId === setId); if (!mine.length) return;
        s.pricingFees = s.pricingFees.filter((f) => !(f.tableId === t.id && f.setId === setId));
        log(s, u.id, "pricing_table_changed", "pricing_table", t.id, { op: "fee_set_remove", table: t.name, fee: "settlement", set_id: setId, before: { states: setSummary(mine).states }, after: null }); save(s);
      },
      // Members are EMAILS (lower-cased, trimmed, ANY domain: reps or individual clients), one email in at most ONE table; the person need not have an account yet.
      // Returns "added" | "moved" | "already". An email that is in ANOTHER table is refused with a message naming it, unless opts.move.
      async adminAddPricingMember(tableId, email, opts) {
        const s = load(), u = needAdmin(s), t = pricingTable(s, tableId), e = lc(email); s.pricingMembers = s.pricingMembers || [];
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) err("Enter a valid email address.");
        if (e.length > 254) err("That email address is too long.");
        const cur = s.pricingMembers.find((m) => m.email === e);
        if (cur) {
          if (cur.tableId === t.id) return "already";
          const from = s.pricingTables.find((x) => x.id === cur.tableId);
          if (!(opts && opts.move)) err(e + ' is already in pricing table "' + (from ? from.name : "another table") + '".');
          cur.tableId = t.id; cur.addedBy = u.id; cur.addedAt = new Date().toISOString();
          log(s, u.id, "pricing_table_changed", "pricing_table", t.id, { op: "member_move", email: e, table: t.name, from_table: from ? from.name : null, from_table_id: from ? from.id : null }); save(s); return "moved";
        }
        s.pricingMembers.push({ id: uid(), tableId: t.id, email: e, addedBy: u.id, addedAt: new Date().toISOString() });
        log(s, u.id, "pricing_table_changed", "pricing_table", t.id, { op: "member_add", email: e, table: t.name }); save(s); return "added";
      },
      async adminRemovePricingMember(tableId, email) {
        const s = load(), u = needAdmin(s), t = pricingTable(s, tableId), e = lc(email);
        const i = (s.pricingMembers || []).findIndex((m) => m.tableId === t.id && m.email === e); if (i < 0) return;
        s.pricingMembers.splice(i, 1); log(s, u.id, "pricing_table_changed", "pricing_table", t.id, { op: "member_remove", email: e, table: t.name }); save(s);
      },
      async adminAuditLog(limit) { const s = load(); needAdmin(s); return clone(s.audit.slice(0, limit || 100)); },
      async adminLogQuoteView(id) { const s = load(), u = need(s); if (!isAdminRole(u)) return; log(s, u.id, "quote_viewed_by_admin", "quote", id, {}); save(s); },

      // test/demo helper (mock only): put the sample data back
      async _reset() { localStorage.removeItem(KEY); localStorage.removeItem(SKEY); },
    };

    function decideFees(s, u, id, status, note) {
      const b = (s.claFeeBatches || []).find((x) => x.id === id) || err("No such upload.");
      if (b.status !== "pending") err("This upload was already " + b.status + ".");
      const now = new Date().toISOString();
      if (status === "approved") {
        s.claFeesLive = (s.claFeesLive || []).filter((r) => !b.states.includes(r.state))
          .concat(b.rows.map((r) => Object.assign({}, r, { batchId: b.id, approvedBy: u.id, approvedAt: now })));
      }
      Object.assign(b, { status, decidedBy: u.id, decidedAt: now, decisionNote: (note || "").trim().slice(0, 500) || null });
      log(s, u.id, "cla_fees_changed", "cla_fee_batch", b.id, { op: { approved: "approve", rejected: "reject", withdrawn: "withdraw" }[status], states: b.states, rows: b.rowCount, note: b.decisionNote }); save(s);
    }
    function invite(s, actor, o, asRep) {
      const e = lc(o.email), role = o.role, adminRules = isAdminRole(actor) && !asRep, adminRole = role === "super_admin" || role === "admin";
      if (adminRules && adminRole && !isSuper(actor)) err("Only a super admin can invite an admin or super admin.");
      const flagged = role === "rep" || (adminRole && !!o.isRep);
      if (o.isRep && (!adminRules || !adminRole)) err("Only a super admin can invite an admin or super admin who also works as a rep.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) err("Enter a valid email address.");
      if (flagged && !e.endsWith("@clatitle.com")) err("Reps must use an @clatitle.com email.");
      if (s.users.some((x) => x.email === e)) err("That email already has an account.");
      const cell = cellOrNull(o.cellPhone);
      const existing = s.assignments.find((a) => a.clientEmail === e && a.active);
      if (role === "client" && existing && !adminRules && existing.repId !== actor.id) err("That client already belongs to another rep.");
      s.invitations = s.invitations.filter((i) => i.email !== e);
      s.invitations.push({ email: e, role, isRep: flagged, invitedBy: actor.id, cellPhone: cell,
        firstName: (o.firstName || o.first_name || "").trim() || null,
        lastName: (o.lastName || o.last_name || "").trim() || null,
        companyName: (o.companyName || o.company || o.company_name || "").trim() || null,
        createdAt: new Date().toISOString() });
      if (role === "client" && o.repId) {
        if (!s.users.some((x) => x.id === o.repId && isRep(x))) err("Pick a rep.");
        s.assignments.filter((a) => a.clientEmail === e && a.active && a.repId !== o.repId).forEach((a) => (a.active = false));
        if (!s.assignments.some((a) => a.clientEmail === e && a.active))
          s.assignments.push({ id: uid(), clientEmail: e, clientUserId: null, repId: o.repId, active: true, createdAt: new Date().toISOString() });
      }
      log(s, actor.id, "invite_sent", "invitation", null, { email: e, role, rep_id: o.repId || null, is_rep: flagged }); save(s);
      return { ok: true, mockNote: "Demo mode: no email is sent." };
    }
    return A;
  };
})();
