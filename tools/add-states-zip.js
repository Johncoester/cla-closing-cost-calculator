// Adds every other state + DC to zip-county.js, keeping the existing Census-built rows for MD, VA, DC, FL, PA, WV, MI as they are.
// Counties: Census 2020 national county list (national_county2020.txt). ZIP -> county: HUD-USPS ZIP crosswalk as packaged in the
// npm package zipcodes-nrviens (resources/zip_fips_county_code_and_state.csv). (Census's own ZCTA file can't be downloaded from here.)
// usage: node tools/add-states-zip.js <national_county2020.txt> <zip_fips_county_code_and_state.csv>
const fs=require("fs"),[,,natF,hudF]=process.argv;
const {CLA_COUNTIES:C0,CLA_ZIPS:Z0}=require("../zip-county.js");
const OLD=new Set(["MD","VA","DC","FL","PA","WV","MI"]),SKIP=new Set(["AS","GU","MP","PR","UM","VI"]);
const nm=n=>n.endsWith(" County")?n.slice(0,-7):/ city$/.test(n)?n.replace(/ city$/," City"):n;
const C=Object.assign({},C0);
for(const l of fs.readFileSync(natF,"utf8").split(/\r?\n/).filter(l=>/^[A-Z][A-Z]\|\d\d\|\d{3}\|/.test(l))){const a=l.split("|");if(a.length<5||OLD.has(a[0])||SKIP.has(a[0]))continue;C[a[1]+a[2]]=[a[0],nm(a[4])]}
const Z=Object.assign({},Z0),add={};
for(const l of fs.readFileSync(hudF,"utf8").split(/\r?\n/).slice(1)){const a=l.trim().split(",");if(a.length<4)continue;const [zip,fips]=a;
 if(Z0[zip]||!C[fips]||OLD.has(C[fips][0]))continue;(add[zip]=add[zip]||[]).push(fips)}
for(const [z,f] of Object.entries(add))Z[z]=[...new Set(f)].join(",");
const zs=Object.fromEntries(Object.keys(Z).sort().map(k=>[k,Z[k]]));
const cs=Object.fromEntries(Object.entries(C).sort((a,b)=>a[1][0].localeCompare(b[1][0])||a[1][1].localeCompare(b[1][1])));
const head=fs.readFileSync("zip-county.js","utf8").split("\nvar CLA_COUNTIES=")[0].replace(/^\/\/ ZIP -> county lookup for [^\n]*/,"// ZIP -> county lookup for all 50 states + DC.");
fs.writeFileSync("zip-county.js",(head.includes("HUD-USPS")?head:head+"\n// 2026-12-02: the other 43 states added by tools/add-states-zip.js: counties from Census national_county2020.txt, ZIPs from the HUD-USPS ZIP crosswalk\n// (npm zipcodes-nrviens). Those ZIPs list every county the ZIP touches, in HUD's order (not by land share).")+
 "\nvar CLA_COUNTIES="+JSON.stringify(cs)+";\nvar CLA_ZIPS="+JSON.stringify(zs)+";\nif(typeof module!==\"undefined\")module.exports={CLA_COUNTIES,CLA_ZIPS};\n");
const n={};for(const v of Object.values(cs))n[v[0]]=(n[v[0]]||0)+1;console.log(Object.keys(n).length,"states",Object.keys(cs).length,"counties",Object.keys(zs).length,"zips",fs.statSync("zip-county.js").size,"bytes");
