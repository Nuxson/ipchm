import { DEFAULT_HOTKEY } from "./core.js";

  const state = {
    loading: true,
    fatalError: "",
    view: "profiles",
    profiles: [],
    settings: { hotkey: DEFAULT_HOTKEY },
    elevated: false,
    autostart: false,
    autostartSaving: false,
    dataDir: "",
    version: "0.1.0",
    hotkeyWarning: null,

    adapters: [],
    adaptersLoading: true,
    adaptersRefreshing: false,
    adaptersError: "",

    selectedId: null,
    draft: null,
    isNew: false,
    dirty: false,
    errors: {},
    search: "",

    saving: false,
    applying: false,
    applyingId: null,
    recentApply: null,
    pendingSaveKind: null,

    recordingHotkey: false,
    hotkeySaving: false,
    hotkeyError: "",

    applyProgress: null,

    updateChecking: false,
    updateInstalling: false,
    updateInfo: null,
    updateStatus: "",
    updateStatusKind: "",
    updateProgress: { stage: "", downloaded: 0, total: null },
    updateLog: [],
    updateLogStages: {},

    dialog: null,
  };

  function emptyDraft() {
    return {
      id: null,
      name: "",
      adapterId: "",
      adapterName: "",
      ipMode: "dhcp",
      ipAddress: "",
      subnetMask: "",
      gateway: "",
      dnsMode: "auto",
      dnsPrimary: "",
      dnsSecondary: "",
    };
  }

  function draftFromProfile(profile) {
    return {
      id: profile.id,
      name: profile.name || "",
      adapterId: profile.adapterId || "",
      adapterName: profile.adapterName || "",
      ipMode: profile.ipMode === "static" ? "static" : "dhcp",
      ipAddress: profile.ipAddress || "",
      subnetMask: profile.subnetMask || "",
      gateway: profile.gateway || "",
      dnsMode: profile.dnsMode === "manual" ? "manual" : "auto",
      dnsPrimary: profile.dnsPrimary || "",
      dnsSecondary: profile.dnsSecondary || "",
    };
  }

  function draftPayload() {
    const d = state.draft;
    return {
      id: d.id || null,
      name: d.name.trim(),
      adapterId: d.adapterId,
      adapterName: d.adapterName,
      ipMode: d.ipMode,
      ipAddress: d.ipAddress.trim(),
      subnetMask: d.subnetMask.trim(),
      gateway: d.gateway.trim(),
      dnsMode: d.dnsMode,
      dnsPrimary: d.dnsPrimary.trim(),
      dnsSecondary: d.dnsSecondary.trim(),
    };
  }

  function applySnapshot(snapshot, preserveDraft) {
    state.profiles = Array.isArray(snapshot.profiles) ? snapshot.profiles : [];
    state.settings =
      snapshot.settings && snapshot.settings.hotkey
        ? { hotkey: snapshot.settings.hotkey }
        : { hotkey: DEFAULT_HOTKEY };
    state.elevated = Boolean(snapshot.elevated);
    state.autostart = Boolean(snapshot.autostart);
    state.dataDir = snapshot.dataDir || "";
    state.version = snapshot.version || "0.1.0";
    state.hotkeyWarning = snapshot.hotkeyWarning || null;

    if (!preserveDraft) {
      if (state.profiles.length) {
        const selected =
          state.profiles.find((profile) => profile.id === state.selectedId) || state.profiles[0];
        state.selectedId = selected.id;
        state.draft = draftFromProfile(selected);
        state.isNew = false;
      } else {
        state.selectedId = null;
        state.draft = null;
        state.isNew = false;
      }
      state.dirty = false;
      state.errors = {};
      return;
    }

    if (state.isNew) return;

    if (state.selectedId) {
      const selected = state.profiles.find((profile) => profile.id === state.selectedId);
      if (selected) {
        if (!state.dirty) state.draft = draftFromProfile(selected);
        return;
      }
    }

    if (!state.draft || !state.dirty) {
      if (state.profiles.length) {
        state.selectedId = state.profiles[0].id;
        state.draft = draftFromProfile(state.profiles[0]);
        state.isNew = false;
      } else {
        state.selectedId = null;
        state.draft = null;
        state.isNew = false;
      }
      state.dirty = false;
      state.errors = {};
    }
  }

  function upsertProfileLocal(saved) {
    const index = state.profiles.findIndex((profile) => profile.id === saved.id);
    if (index >= 0) state.profiles[index] = saved;
    else state.profiles.push(saved);
  }

  function parseIpv4(value) {
    const text = String(value || "").trim();
    const parts = text.split(".");
    if (parts.length !== 4) return null;
    let result = 0;
    for (const part of parts) {
      if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
      const octet = Number(part);
      if (octet > 255) return null;
      result = result * 256 + octet;
    }
    return result >>> 0;
  }

  function isValidMask(value) {
    const mask = parseIpv4(value);
    if (mask === null || mask === 0) return false;
    const inverted = ~mask >>> 0;
    return ((inverted & ((inverted + 1) >>> 0)) >>> 0) === 0;
  }

  function validateDraft(draft) {
    const errors = {};
    const name = draft.name.trim();

    if (!name) errors.name = "Введите название профиля";
    else if ([...name].length > 48) errors.name = "Название не должно превышать 48 символов";

    if (!draft.adapterId) errors.adapterId = "Выберите сетевой адаптер";

    if (
      name &&
      state.profiles.some(
        (profile) => profile.id !== draft.id && profile.name.trim().toLowerCase() === name.toLowerCase()
      )
    ) {
      errors.name = "Профиль с таким названием уже существует";
    }

    if (draft.ipMode === "static") {
      const ip = parseIpv4(draft.ipAddress);
      if (!draft.ipAddress.trim()) errors.ipAddress = "Введите IP-адрес";
      else if (ip === null) errors.ipAddress = "Некорректный IPv4-адрес. Пример: 192.168.1.50";
      else if (ip === 0 || ip === 0xffffffff) errors.ipAddress = "Этот IP-адрес нельзя назначить";

      const mask = parseIpv4(draft.subnetMask);
      if (!draft.subnetMask.trim()) errors.subnetMask = "Введите маску подсети";
      else if (mask === null) errors.subnetMask = "Некорректная маска. Пример: 255.255.255.0";
      else if (mask === 0) errors.subnetMask = "Маска не может быть 0.0.0.0";
      else if (!isValidMask(draft.subnetMask)) {
        errors.subnetMask = "Маска должна быть непрерывной, например 255.255.255.0";
      }

      const gatewayText = draft.gateway.trim();
      if (gatewayText) {
        const gateway = parseIpv4(gatewayText);
        if (gateway === null) errors.gateway = "Некорректный IPv4-адрес шлюза";
        else if (gateway === 0 || gateway === 0xffffffff) errors.gateway = "Этот адрес нельзя использовать как шлюз";
        else if (ip !== null && gateway === ip) errors.gateway = "Шлюз не может совпадать с IP-адресом";
      }
    }

    if (draft.dnsMode === "manual") {
      const dnsPrimary = parseIpv4(draft.dnsPrimary);
      if (!draft.dnsPrimary.trim()) errors.dnsPrimary = "Введите адрес DNS-сервера";
      else if (dnsPrimary === null || dnsPrimary === 0 || dnsPrimary === 0xffffffff) {
        errors.dnsPrimary = "Некорректный IPv4-адрес DNS";
      }

      const secondaryText = draft.dnsSecondary.trim();
      if (secondaryText) {
        const dnsSecondary = parseIpv4(secondaryText);
        if (dnsSecondary === null || dnsSecondary === 0 || dnsSecondary === 0xffffffff) {
          errors.dnsSecondary = "Некорректный IPv4-адрес DNS";
        }
      }
    }

    return errors;
  }

export {
  state,
  emptyDraft,
  draftFromProfile,
  draftPayload,
  applySnapshot,
  upsertProfileLocal,
  parseIpv4,
  isValidMask,
  validateDraft,
};
