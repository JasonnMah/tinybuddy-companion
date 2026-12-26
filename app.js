import { paintLake } from "./landscape.js";
import { Transfer, loadFocus, saveFocus, renderFocus } from "./stats.js";

export const UART = {
  service: "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  rx: "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
  tx: "6e400003-b5a3-f393-e0a9-e50e24dcca9e"
};
const zone = "Asia/Singapore";
const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: zone, calendar: "gregory", numberingSystem: "latn", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
  minute: "2-digit", second: "2-digit"
});
const dateLabel = new Intl.DateTimeFormat("en-GB", {
  timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric"
});

export function singapore(date) {
  const result = {};
  for (const {type, value} of formatter.formatToParts(date)) result[type] = value;
  // Older Intl implementations can represent the start of the day as 24:00.
  if (result.hour === "24") result.hour = "00";
  return result;
}

export function timestamp(date) {
  const {year, month, day, hour, minute, second} = singapore(date);
  if (+year < 2000 || +year > 2063) throw new Error("Check your system date. TinyBuddy supports 2000–2063.");
  const message = "TIME:" + year + month + day + hour + minute + second;
  if (!/^TIME:[0-9]{14}$/.test(message)) throw new Error("Could not format the Singapore time.");
  return new TextEncoder().encode(message);
}

export function supportProblem(secure, bluetooth) {
  if (!secure) return "Open this page over HTTPS to use Bluetooth. On Windows you can also use localhost.";
  if (typeof bluetooth?.requestDevice !== "function")
    return "Web Bluetooth is unavailable. Open this page in Bluefy on iPhone or Chrome or Edge on Windows.";
  return "";
}

export function chooseWriter(rx) {
  const props = rx.properties;
  if (props?.writeWithoutResponse !== false && typeof rx.writeValueWithoutResponse === "function")
    return data => rx.writeValueWithoutResponse(data);
  // Legacy Web Bluetooth may choose the write type automatically. Only use it
  // when a write with response is impossible on this characteristic.
  if (props?.writeWithoutResponse === true && props.write === false && typeof rx.writeValue === "function")
    return data => rx.writeValue(data);
  throw new Error("This browser or RX characteristic does not support Write Without Response. Update Bluefy or try desktop Chrome or Edge.");
}

const unconfirmed = "Sync could not be confirmed. Check the TinyBuddy clock before trying again.";
const modeHint = "Open Settings › Sync Clock › Bluetooth Sync on TinyBuddy, not Bluetooth Test.";
const errors = {
  __proto__: null,
  "ERR:FORMAT": "TinyBuddy rejected the timestamp format. Check that Phase 4B is installed.",
  "ERR:DATE": "TinyBuddy rejected the date. Check your system date.",
  "ERR:TIME": "TinyBuddy rejected the time. Check your system clock."
};

function describe(error, stage, hint) {
  if (error.name === "SecurityError" || error.name === "NotAllowedError")
    return "Bluetooth permission is blocked. Allow Bluetooth for this browser and site.";
  if (stage === "picker") {
    if (/disabled|powered off|turned off|unavailable|adapter/i.test(error.message))
      return "Bluetooth is unavailable. Turn it on and check the browser’s Bluetooth permission.";
    if (error.name === "AbortError" || /cancel/i.test(error.message)) return "Device selection cancelled.";
    if (error.name === "NotFoundError") return "No device selected or TinyBuddy not found. " + hint;
    return "Could not open the device picker. Turn on Bluetooth and allow browser access.";
  }
  if (error.name === "NotFoundError")
    return stage === "service" ? "Nordic UART service not found. " + hint : "Missing UART characteristic. Check the TinyBuddy firmware.";
  if (error.name === "NetworkError")
    return stage === "write" ? unconfirmed : "Connection failed. Check Bluetooth, move closer and disconnect other apps.";
  return error.message || "Connection failed. Turn on Bluetooth and make sure TinyBuddy is nearby.";
}

// One foreground transaction per user gesture. The acknowledgement is armed
// before the write, so an immediate notification and disconnect cannot be lost.
export function createSync({ bluetooth, secure, onState = () => {}, now = () => new Date(),
                             setupMs = 12000, ackMs = 6000, paceMs = 60, page = globalThis.window }) {
  let busy = false;
  return async function sync(mode = "clock") {
    const transfer = mode === "focus" ? new Transfer() : null;
    const hint = transfer ? "Open Today and press Up for Sync Statistics." : modeHint;
    const failure = transfer ? "Statistics transfer interrupted. Reopen Sync Statistics to try again." : unconfirmed;
    if (busy) return null;
    const problem = supportProblem(secure, bluetooth);
    if (problem) throw new Error(problem);
    busy = true;
    let device, tx, timer, stage = "picker", disposed = false, abandoned = false;
    let fail, accept, reject, sentAt, pendingRequest;
    // One outstanding request. Ignore identical old notifications without extending the timeout.
    function sendStats(command, retry = false) {
      if (disposed || abandoned) return;
      if (!device.gatt.connected) { onDrop(); return; }
      pendingRequest = command;
      timer = setTimeout(() => {
        if (!retry && command.startsWith("GET:")) sendStats(command,true);
        else reject(new Error("Statistics transfer timed out. " + hint));
      }, ackMs);
      try {
        const result = writer(new TextEncoder().encode(command));
        Promise.resolve(result).catch(() => {
          if (pendingRequest === command) reject(new Error("Could not send statistics request."));
        });
      } catch (error) { reject(error); }
    }
    let writer;
    const interrupted = new Promise((_, stop) => { fail = stop; });
    function disconnect() {
      try { device?.gatt?.disconnect(); } catch { /* Already out of range. */ }
    }
    function onLeave() {
      abandoned = true;
      fail(new Error("Sync stopped because the page closed or was hidden." + (sentAt ? " " + unconfirmed : "")));
      disconnect();
    }
    function checkVisibility() {
      if (page?.document?.hidden) onLeave();
    }
    function onDrop() {
      fail(new Error(stage === "write" ? failure : "TinyBuddy disconnected before sync. " + hint));
    }
    function onReply(event) {
      if (!sentAt && !pendingRequest) return;
      const value = event.target?.value;
      if (!(value instanceof DataView) || value.byteLength > 20) {
        reject(new Error("Invalid Bluetooth notification. " + failure));
        return;
      }
      let reply = "";
      for (let i=0; i<value.byteLength; i++) reply += String.fromCharCode(value.getUint8(i));
      if (transfer) {
        try {
          const next = transfer.receive(reply);
          if (!next) return;
          clearTimeout(timer);
          pendingRequest = null;
          if (typeof next !== "string") { accept(next); return; }
          onState(next === "DONE" ? "Confirming" : "Reading " + (transfer.parts.length+1) + "/16","connected");
          timer = setTimeout(() => sendStats(next),paceMs);
        } catch (error) { reject(error); }
        return;
      }
      if (reply === "OK:TIME") accept(sentAt);
      else reject(new Error(errors[reply] || "Unexpected reply. " + modeHint));
    }
    const guarded = task => Promise.race([interrupted, task]);
    try {
      onState("Choosing device", "pending");
      const picker = bluetooth.requestDevice({
        filters: [{ name: "TinyBuddy" }], optionalServices: [UART.service]
      });
      page?.addEventListener("pagehide", onLeave);
      device = await guarded(picker);
      page?.document?.addEventListener("visibilitychange", checkVisibility);
      if (page?.document?.hidden) throw new Error("Keep this page visible while syncing.");
      stage = "connection";
      if (!device?.gatt || (device.name && device.name !== "TinyBuddy"))
        throw new Error("Select a TinyBuddy device with Bluetooth GATT support.");
      device.addEventListener("gattserverdisconnected", onDrop);
      onState("Connecting", "pending");
      timer = setTimeout(() => fail(new Error("Connection timed out. " + hint)), setupMs);
      const connecting = device.gatt.connect();
      connecting.then(() => { if (disposed || abandoned) disconnect(); }, () => {});
      const server = await guarded(connecting);
      stage = "service";
      onState("Connected", "connected");
      const service = await guarded(server.getPrimaryService(UART.service));
      stage = "characteristics";
      const rx = await guarded(service.getCharacteristic(UART.rx));
      tx = await guarded(service.getCharacteristic(UART.tx));
      writer = chooseWriter(rx);
      if (!tx?.startNotifications || tx.properties?.notify === false)
        throw new Error("TinyBuddy TX notifications are unavailable. Check the firmware and browser.");
      tx.addEventListener("characteristicvaluechanged", onReply);
      stage = "subscribe";
      await guarded(tx.startNotifications());
      clearTimeout(timer);
      if (abandoned) throw new Error("Sync stopped because the page closed or was hidden.");
      if (!server.connected) throw new Error("TinyBuddy disconnected before sync.");
      stage = "write";
      onState("Syncing", "connected");
      const acknowledgement = new Promise((resolve, decline) => { accept = resolve; reject = decline; });
      const result = guarded(acknowledgement);
      if (transfer) {
        sendStats("STATS");
        return await result;
      }
      timer = setTimeout(() => reject(new Error("No acknowledgement. " + modeHint + " " + unconfirmed)), ackMs);
      try {
        sentAt = now();
        const bytes = timestamp(sentAt);
        // Never retry a failed write. Only a notification resolves the transaction.
        Promise.resolve(writer(bytes)).catch(() => reject(new Error("Bluetooth write failed. " + unconfirmed)));
      } catch (error) { reject(error); }
      return await result;
    } catch (error) {
      throw new Error(describe(error, stage, hint));
    } finally {
      disposed = true;
      clearTimeout(timer);
      page?.removeEventListener("pagehide", onLeave);
      page?.document?.removeEventListener("visibilitychange", checkVisibility);
      tx?.removeEventListener("characteristicvaluechanged", onReply);
      device?.removeEventListener("gattserverdisconnected", onDrop);
      disconnect(); // Releases this one-shot connection and its notification subscription.
      busy = false;
      onState("Disconnected", "idle");
    }
  };
}

function init() {
  const get = id => document.getElementById(id);
  const button = get("sync"), feedback = get("feedback"), status = get("status");
  const key = "tinybuddy.lastConfirmed";
  const lastFormat = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  });
  function remember(date) {
    get("last").textContent = "Last synced · " + lastFormat.format(date) + " SGT";
    get("last").hidden = false;
  }
  try {
    const stored = localStorage.getItem(key);
    if (stored && Number.isFinite(Date.parse(stored))) remember(new Date(stored));
  } catch { /* Private browsing can disable storage. */ }
  function show(message, kind) {
    feedback.dataset.kind = kind;
    feedback.textContent = message;
  }
  function tick() {
    const date = new Date();
    const {hour,minute,second,year,month,day} = singapore(date);
    get("hours").textContent = hour;
    get("minutes").textContent = minute;
    get("seconds").textContent = second;
    get("clock").dateTime = hour + ":" + minute + ":" + second;
    get("date").textContent = dateLabel.format(date);
    const dayLabel = get("dayLabel");
    dayLabel.textContent = dayLabel.dataset.day === year+month+day ? "Today's focus" : "Focus time";
    setTimeout(tick, 1000 - date.getMilliseconds());
  }
  const config = { bluetooth: navigator.bluetooth, secure: window.isSecureContext };
  const problem = supportProblem(config.secure, config.bluetooth);
  let mode = "clock";
  const tabs = [get("clockTab"),get("focusTab")];
  const label = () => mode === "clock" ? "Connect & Sync Clock" : "Sync Productivity Data";
  renderFocus(loadFocus(),lastFormat);
  tick();
  for (const tab of tabs) tab.addEventListener("click", () => {
    if (mode === tab.dataset.mode) return;
    mode = tab.dataset.mode;
    const focus = mode === "focus";
    document.querySelector("main").classList.toggle("focus",focus);
    get("focusPanel").hidden = !focus;
    get("clockHelp").hidden = focus;
    get("focusHelp").hidden = !focus;
    for (const item of tabs) item.setAttribute("aria-pressed",String(item===tab));
    button.querySelector("span").textContent = label();
    show(problem,problem ? "error" : "");
  });
  if (problem) {
    status.textContent = "Unavailable";
    show(problem, "error");
  } else {
    button.disabled = false;
    const sync = createSync({ ...config, onState(label, link) {
      status.dataset.link = link;
      status.textContent = label;
      if (link !== "idle") button.querySelector("span").textContent = label + "…";
    }});
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      button.disabled = true;
      tabs.forEach(tab => tab.disabled = true);
      show("", "");
      try {
        const confirmed = await sync(mode);
        if (!confirmed) return;
        if (mode === "focus") {
          const data = saveFocus(confirmed,Date.now());
          renderFocus(data,lastFormat);
          show(data.saved ? "Focus data synced and saved on this browser." :
            "Synced for this visit. Browser storage is unavailable.",data.saved ? "success" : "error");
          return;
        }
        remember(confirmed);
        show("TinyBuddy confirmed the clock sync.", "success");
        try { localStorage.setItem(key, confirmed.toISOString()); } catch { /* Session only. */ }
      } catch (error) { show(error.message, "error"); }
      finally {
        button.disabled = false;
        tabs.forEach(tab => tab.disabled = false);
        button.querySelector("span").textContent = label();
      }
    });
  }
  paintLake(get("landscape"));
}

if (typeof document !== "undefined") init();
