// v1 wire format is shared with TinyBuddy/StatsSync.cpp.
const storageKey = "tinybuddy.focus.v1";
const invalid = () => { throw new Error("Invalid statistics. Reopen Sync Statistics on TinyBuddy and try again."); };

function checksum(text) {
  let crc = 0xffffffff;
  for (const c of text) {
    crc ^= c.charCodeAt(0);
    for (let i=0; i<8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return ((~crc) >>> 0).toString(16).padStart(8,"0").toUpperCase();
}

function dateKey(date) {
  return Number(date.toISOString().slice(0,10).replaceAll("-",""));
}

function asDate(key) {
  const date = new Date(Date.UTC(Math.floor(key/10000), Math.floor(key/100)%100-1, key%100));
  if (key < 20000101 || key > 20631231 || dateKey(date) !== key) invalid();
  return date;
}

export function decode(header, payload) {
  if (typeof header !== "string" || !/^S:1:016:216:[A-F0-9]{8}$/.test(header) ||
      typeof payload !== "string" || !/^[A-F0-9]{216}$/.test(payload) ||
      checksum(payload) !== header.slice(12)) invalid();
  const words = payload.match(/.{8}/g).map(hex => parseInt(hex,16));
  const [date,goal,seconds,trees,pendingSeconds,pendingTrees] = words;
  if (date) asDate(date);
  if (![30,60,90,120].includes(goal)) invalid();
  const records = new Map();
  let totalTime = pendingSeconds, totalTrees = pendingTrees;
  for (let i=6; i<words.length; i+=3) {
    const [key,time,count] = words.slice(i,i+3);
    if (!key && !time && !count) continue;
    asDate(key);
    if (records.has(key)) invalid();
    records.set(key,{seconds:time,trees:count});
    totalTime += time;
    totalTrees += count;
  }
  if (totalTime > seconds || totalTrees > trees) invalid();
  return {date,goal,seconds,trees,pendingSeconds,pendingTrees,records};
}

export class Transfer {
  header = "";
  parts = [];
  receive(message) {
    if (message === this.header && this.header) return null;
    if (!this.header) {
      if (!/^S:1:016:216:[A-F0-9]{8}$/.test(message))
        throw new Error("Open Today → Up on TinyBuddy with Phase 4C installed.");
      this.header = message;
      return "GET:000";
    }
    if (message === "OK:STATS" && this.snapshot) return this.snapshot;
    const match = /^R:([0-9]{3}):([A-F0-9]{1,14})$/.exec(message);
    if (!match) invalid();
    const index = Number(match[1]), data = match[2];
    if (index < this.parts.length && this.parts[index] === data) return null;
    if (index !== this.parts.length || index >= 16 || data.length !== (index===15 ? 6 : 14)) invalid();
    this.parts.push(data);
    if (this.parts.length < 16) return "GET:" + String(this.parts.length).padStart(3,"0");
    const payload = this.parts.join("");
    decode(this.header,payload); // Validate before confirming receipt to the board.
    this.snapshot = {header:this.header,payload};
    return "DONE";
  }
}

export function loadFocus(storage) {
  try {
    const {header,payload,synced} = JSON.parse((storage || window.localStorage).getItem(storageKey));
    if (!Number.isSafeInteger(synced) || !Number.isFinite(new Date(synced).getTime())) return null;
    return {...decode(header,payload),synced};
  } catch { return null; }
}

export function saveFocus({header,payload},synced,storage) {
  const data = decode(header,payload);
  let saved = true;
  try { (storage || window.localStorage).setItem(storageKey,JSON.stringify({header,payload,synced})); }
  catch { saved = false; }
  return {...data,synced,saved};
}

export function week(data) {
  if (!data.date) return [];
  const end = asDate(data.date);
  return Array.from({length:7},(_,i) => {
    const date = new Date(end.getTime() - (6-i)*86400000);
    return {date,record:data.records.get(dateKey(date))};
  });
}

function duration(seconds) {
  const h = Math.floor(seconds/3600), m = Math.floor(seconds/60)%60, s = seconds%60;
  return [h && h+"h", (m || (!h && !s)) ? m+"m" : "",s && s+"s"].filter(Boolean).join(" ");
}

const dayFormat = new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
export function renderFocus(data, lastFormat) {
  const get = id => document.getElementById(id);
  get("empty").hidden = !!data;
  get("metrics").hidden = !data;
  if (!data) return;
  const today = data.records.get(data.date) || {seconds:0,trees:0};
  get("dayLabel").dataset.day = String(data.date);
  get("asOf").textContent = data.date ? "Device day · "+dayFormat.format(asDate(data.date)) : "Device clock unset";
  get("focusTime").textContent = data.date ? duration(today.seconds) : "—";
  get("trees").textContent = data.date ? today.trees : "—";
  get("goal").textContent = data.goal+" min goal";
  const percent = today.seconds*100/(60*data.goal);
  get("percent").textContent = data.date ? Math.floor(percent)+"%" : "—";
  get("progress").hidden = !data.date;
  get("progress").value = Math.min(percent,100);
  get("lifeTime").textContent = duration(data.seconds);
  get("lifeTrees").textContent = data.trees;
  get("pending").hidden = !data.pendingTrees;
  get("pending").textContent = "Undated · "+duration(data.pendingSeconds)+" · "+data.pendingTrees+" trees included in lifetime totals only.";
  get("statsLast").textContent = "Last synced · "+lastFormat.format(new Date(data.synced))+" SGT";
  const chart = get("week");
  chart.replaceChildren();
  const days = week(data);
  const max = Math.max(1,...days.map(d=>d.record?.seconds || 0));
  get("legend").textContent = data.date ? "Minutes by date · — means no stored record" :
    "Set the device clock and sync again for a dated week.";
  for (const {date,record} of days) {
    const column = document.createElement("li");
    const label = dayFormat.format(date);
    column.setAttribute("aria-label",label+", "+(record ? duration(record.seconds) : "no stored record"));
    column.title = column.getAttribute("aria-label");
    const amount = document.createElement("span");
    amount.textContent = record ? Math.floor(record.seconds/60) : "—";
    const bar = document.createElement("i");
    bar.style.height = (record ? 60*record.seconds/max : 0)+"px";
    const tick = document.createElement("small");
    tick.textContent = date.getUTCDate()+"/"+(date.getUTCMonth()+1);
    column.append(amount,bar,tick);
    chart.append(column);
  }
}
