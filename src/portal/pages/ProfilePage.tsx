import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, Check, Moon, Sun, Trash2 } from "lucide-react";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useAuth } from "../PortalContext";

const MAX_AVATAR_BYTES = 10 * 1024 * 1024; // 10MB original limit
const AVATAR_TARGET_SIZE = 512; // px (square, center-crop)
const AVATAR_WEBP_QUALITY = 0.85;
const ACCEPTED: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/avif": "avif",
  "image/tiff": "tiff",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

/**
 * Resize/crop to a square WEBP (or JPEG fallback) for small, fast avatars.
 * GIFs are returned as-is to preserve animation.
 * On any error (e.g. unsupported decode like HEIC in some browsers), falls back to original.
 */
async function optimizeAvatarFile(file: File): Promise<File> {
  const type = (file.type || "").toLowerCase();
  // Preserve animated GIFs (canvas would flatten animation).
  if (type === "image/gif") return file;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read image."));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return file;

    const side = Math.min(srcW, srcH);
    const sx = Math.floor((srcW - side) / 2);
    const sy = Math.floor((srcH - side) / 2);
    const target = Math.min(AVATAR_TARGET_SIZE, side);

    const canvas = document.createElement("canvas");
    canvas.width = target;
    canvas.height = target;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, target, target);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, target, target);

    const blob: Blob | null = await new Promise((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/webp", AVATAR_WEBP_QUALITY),
    );
    const outBlob = blob && blob.type === "image/webp"
      ? blob
      : await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), "image/jpeg", AVATAR_WEBP_QUALITY),
        );

    if (!outBlob || outBlob.size < 1) return file;
    // If optimization somehow made it bigger, keep original.
    if (outBlob.size >= file.size) return file;

    const ext = outBlob.type === "image/webp" ? "webp" : "jpg";
    const baseName = (file.name.replace(/\.[^.]+$/, "") || "avatar").slice(0, 100);
    return new File([outBlob], `${baseName}.${ext}`, { type: outBlob.type, lastModified: Date.now() });
  } catch {
    // Unsupported decode/encode path (e.g. HEIC on some browsers) — upload original.
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const PRESET_COLORS = [
  { name: "Default", value: "#16324f" },
  { name: "Blue", value: "#2563eb" },
  { name: "Green", value: "#16a34a" },
  { name: "Red", value: "#dc2626" },
  { name: "Purple", value: "#7c3aed" },
  { name: "Orange", value: "#ea580c" },
  { name: "Teal", value: "#0d9488" },
  { name: "Pink", value: "#db2777" },
  { name: "Yellow", value: "#ca8a04" },
] as const;

const DEFAULT_COLOR = "#16324f";
const DEFAULT_MODE: "light" | "dark" | "system" = "light";

type Profile = {
  displayName: string;
  fullName: string;
  campusDepartment: string;
  program: string;
  position: string;
  email: string;
  avatarPath: string | null;
  profilePicture: string | null;
  themeColor: string;
  themeMode: "light" | "dark" | "system";
  canChangeCredentials: boolean;
};

const EMPTY: Profile = {
  displayName: "",
  fullName: "",
  campusDepartment: "",
  program: "",
  position: "",
  email: "",
  avatarPath: null,
  profilePicture: null,
  themeColor: DEFAULT_COLOR,
  themeMode: DEFAULT_MODE,
  canChangeCredentials: false,
};

function isHexColor(value: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(value.trim());
}

function normalizeHex(value: string): string {
  const v = value.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(v)) return v.toLowerCase();
  if (/^#[0-9A-Fa-f]{3}$/.test(v)) {
    const s = v.slice(1).toLowerCase();
    return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
  }
  return DEFAULT_COLOR;
}

function contrastText(hex: string): string {
  const clean = normalizeHex(hex).replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#111827" : "#ffffff";
}

function applyAppearance(themeColor: string, themeMode: "light" | "dark" | "system") {
  const root = document.documentElement;
  const color = normalizeHex(themeColor);
  root.style.setProperty("--primary-color", color);
  root.style.setProperty("--primary-foreground", contrastText(color));
  // Keep existing token system in sync.
  root.style.setProperty("--color-brass", color);
  root.style.setProperty("--color-brass-deep", color);

  const resolvedMode =
    themeMode === "system"
      ? (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : themeMode;

  root.setAttribute("data-theme", resolvedMode);
  root.classList.toggle("dark", resolvedMode === "dark");

  try {
    localStorage.setItem("sgov-theme-mode", themeMode);
    localStorage.setItem("sgov-theme", resolvedMode); // backward compat with existing bootstrap
    localStorage.setItem("sgov-primary-color", color);
    localStorage.setItem("sgov-theme-color", color);
  } catch {
    // ignore storage errors
  }
}

export function ProfilePage() {
  const navigate = useNavigate();
  const { pushToast, user, triggerRefresh } = useAuth();
  const [profile, setProfile] = useState<Profile>(EMPTY);
  const [form, setForm] = useState<Profile>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingAppearance, setSavingAppearance] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemoveAvatar, setConfirmRemoveAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/profile", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data?.message ?? "load");
      const next: Profile = {
        displayName: data.profile.displayName ?? "",
        fullName: data.profile.fullName ?? "",
        campusDepartment: data.profile.campusDepartment ?? "",
        program: data.profile.program ?? "",
        position: data.profile.position ?? "",
        email: data.profile.email ?? "",
        avatarPath: data.profile.avatarPath ?? null,
        profilePicture: data.profile.profilePicture ?? data.profile.avatarPath ?? null,
        themeColor: normalizeHex(data.profile.themeColor ?? DEFAULT_COLOR),
        themeMode: (data.profile.themeMode === "dark" || data.profile.themeMode === "system" ? data.profile.themeMode : "light"),
        canChangeCredentials: Boolean(data.profile.canChangeCredentials),
      };
      setProfile(next);
      setForm(next);
      applyAppearance(next.themeColor, next.themeMode);
    } catch {
      pushToast("Could not load profile", "Please refresh and try again.", "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function setField<K extends keyof Profile>(key: K, value: Profile[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function chooseFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      pushToast("Unsupported file", "Please choose an image file (JPG, PNG, WEBP, GIF, etc.).", "error");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      pushToast("Image too large", "Maximum profile picture size is 10 MB.", "error");
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(file));
    setPendingFile(file);
  }

  async function uploadAvatar() {
    if (!pendingFile) return;
    setUploadingPhoto(true);
    setNotice(null);
    try {
      // Optimize client-side (resize/crop to 512x512, WEBP). GIFs keep animation.
      const uploadFile = await optimizeAvatarFile(pendingFile);
      const mime = (uploadFile.type || "image/jpeg").toLowerCase();

      const claimRes = await fetch("/api/profile/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          fileName: uploadFile.name,
          mimeType: mime,
          sizeBytes: uploadFile.size,
        }),
      });
      const claim = await claimRes.json().catch(() => ({}));
      if (!claimRes.ok || !claim.ok || !claim.storagePath) {
        throw new Error(claim?.message ?? claim?.reason ?? "Upload failed.");
      }

      const chunkSize = 2 * 1024 * 1024;
      let offset = 0;
      while (offset < uploadFile.size) {
        const chunk = uploadFile.slice(offset, Math.min(offset + chunkSize, uploadFile.size));
        const putRes = await fetch("/api/profile/avatar", {
          method: "PUT",
          headers: {
            "x-smartgov-path": String(claim.storagePath),
            "x-smartgov-offset": String(offset),
            "x-smartgov-total": String(uploadFile.size),
            "Content-Type": "application/octet-stream",
          },
          body: chunk,
        });
        const put = await putRes.json().catch(() => ({}));
        if (!putRes.ok || !put.ok) {
          throw new Error(put?.message ?? put?.reason ?? "Upload failed.");
        }
        offset += chunk.size;
      }

      const commitRes = await fetch("/api/profile/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "commit",
          storagePath: claim.storagePath,
          mimeType: mime,
          sizeBytes: uploadFile.size,
        }),
      });
      const commit = await commitRes.json().catch(() => ({}));
      if (!commitRes.ok || !commit.ok) {
        throw new Error(commit?.message ?? commit?.reason ?? "Upload failed.");
      }

      if (preview) URL.revokeObjectURL(preview);
      setPreview(null);
      setPendingFile(null);
      setNotice("Profile picture updated.");
      pushToast("Profile picture saved", "Your new profile picture is now active.", "success");
      await load();
      triggerRefresh();
    } catch (error) {
      pushToast("Upload failed", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setUploadingPhoto(false);
    }
  }

  function cancelPreview() {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setPendingFile(null);
  }

  async function removeAvatar() {
    setUploadingPhoto(true);
    setNotice(null);
    try {
      const res = await fetch("/api/profile/avatar", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data?.message ?? "delete");
      if (preview) URL.revokeObjectURL(preview);
      setPreview(null);
      setPendingFile(null);
      setNotice("Profile picture removed.");
      pushToast("Profile picture removed", "Your default avatar will be shown.", "success");
      await load();
      triggerRefresh();
    } catch {
      pushToast("Could not remove photo", "Please try again.", "error");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function saveAppearance() {
    if (!isHexColor(form.themeColor)) {
      pushToast("Invalid color", "Choose a valid hex color like #16324f.", "error");
      return;
    }
    setSavingAppearance(true);
    setNotice(null);
    try {
      const res = await fetch("/api/profile/appearance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ themeColor: normalizeHex(form.themeColor), themeMode: form.themeMode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data?.message ?? "Could not save appearance.");
      applyAppearance(normalizeHex(form.themeColor), form.themeMode);
      setNotice("Appearance settings saved.");
      pushToast("Appearance saved", "Your theme settings were saved for this account.", "success");
      await load();
      triggerRefresh();
    } catch (error) {
      pushToast("Could not save appearance", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setSavingAppearance(false);
    }
  }

  async function saveProfile() {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: form.displayName,
          fullName: form.fullName,
          campusDepartment: form.campusDepartment,
          program: form.program,
          position: form.position,
          ...(form.email !== profile.email ? { email: form.email, currentPassword } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data?.message ?? "save");
      setNotice("Profile saved.");
      pushToast("Profile saved", "Your account details were updated.", "success");
      await load();
    } catch (error) {
      pushToast("Could not save profile", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function requestPasswordChange() {
    setNotice(null);
    try {
      const res = await fetch("/api/profile/password/request", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data?.message ?? "request");
      setNotice("Check your email for a Change password button.");
    } catch (error) {
      pushToast("Could not send email", error instanceof Error ? error.message : "Try again.", "error");
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-10">
        <div className="h-8 w-48 animate-pulse rounded bg-[#F4F2EA]" />
        <div className="mt-6 h-64 animate-pulse rounded-[16px] bg-[#F4F2EA]" />
      </main>
    );
  }

  const avatarSrc = preview
    ?? ((profile.profilePicture || profile.avatarPath)
      ? `/api/profile/avatar?v=${encodeURIComponent((profile.profilePicture || profile.avatarPath) as string)}`
      : null);
  const initials = (profile.displayName || profile.fullName || "U").trim().slice(0, 2).toUpperCase();

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <div data-tour="profile-header" className="flex items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Account</p>
          <h1 className="font-serif-title text-[28px] font-semibold text-[#0D2135]">Your profile</h1>
          <p className="mt-1 text-[13px] text-[#4A6580]">
            Manage your account details, profile picture, and dashboard appearance.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/app/overview")}
          className="rounded-[8px] hairline-border px-3 py-2 text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
        >
          Back to dashboard
        </button>
      </div>

      {notice ? (
        <p className="mt-4 rounded-[8px] bg-[#E7D3A1]/30 px-3 py-2 text-[12px] font-medium text-[#0D2135]">{notice}</p>
      ) : null}

      {/* Profile picture */}
      <section className="mt-6 rounded-2xl bg-white p-6 hairline-border shadow-sm">
        <p className="text-[13px] font-semibold text-[#0D2135]">Profile picture</p>
        <p className="mt-1 text-[12px] text-[#4A6580]">
          Any image format (JPG, PNG, WEBP, GIF, etc.). Max 10 MB. Your picture appears in your profile, navbar, and sidebar.
        </p>

        <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="relative flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--color-ink)] text-[24px] font-semibold text-[var(--color-brass-soft)] ring-2 ring-[var(--primary-color)] ring-offset-2 ring-offset-white">
            <span style={{ color: contrastText(form.themeColor) === "#ffffff" ? "#E7D3A1" : "#16324F" }}>{initials}</span>
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={profile.displayName || "Profile photo"}
                className="absolute inset-0 h-full w-full object-cover"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
              />
            ) : null}
          </div>

          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#F4F2EA] px-4 py-2 text-[12px] font-semibold text-[#16324F] hover:bg-[#E7D3A1]/40 cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" />
                Change Profile Picture
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,.tif,.tiff,.heic,.heif,.ico"
                className="hidden"
                onChange={chooseFile}
              />

              {(profile.profilePicture || profile.avatarPath) && !pendingFile ? (
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => setConfirmRemoveAvatar(true)}
                  className="inline-flex items-center gap-1 rounded-[8px] px-3 py-2 text-[12px] font-semibold text-[#A64545] hover:bg-[#FBEAEA] cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              ) : null}
            </div>

            {pendingFile ? (
              <div className="mt-4 rounded-[12px] border border-[#E7D3A1] bg-[#FBF8F1] p-3">
                <p className="text-[12px] font-medium text-[#0D2135]">Preview before saving</p>
                <p className="mt-1 text-[11px] text-[#4A6580]">
                  {pendingFile.name} ({Math.max(1, Math.round(pendingFile.size / 1024))} KB)
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => void uploadAvatar()}
                    className="rounded-[8px] bg-[#16324F] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#0D2135] cursor-pointer disabled:opacity-50"
                  >
                    {uploadingPhoto ? "Saving..." : "Save"}
                  </button>
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={cancelPreview}
                    className="rounded-[8px] hairline-border px-4 py-2 text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* Appearance */}
      <section className="mt-6 rounded-2xl bg-white p-6 hairline-border shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[13px] font-semibold text-[#0D2135]">Appearance</p>
            <p className="mt-1 text-[12px] text-[#4A6580]">
              Customize your dashboard accent color and theme. Changes apply instantly; save to keep them on every device.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setField("themeColor", DEFAULT_COLOR);
              setField("themeMode", DEFAULT_MODE);
              applyAppearance(DEFAULT_COLOR, DEFAULT_MODE);
              pushToast("Default theme restored", "System default theme (original SmartGov look) applied. Click Save Appearance to keep it for your account only.", "info");
            }}
            className="text-[11px] font-semibold text-[#A64545] hover:underline cursor-pointer"
          >
            Reset to Default Theme
          </button>
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-2">
          <div>
            <p className="text-[12px] font-semibold text-[#0D2135]">Theme mode</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {([
                { value: "light", label: "Light Mode", icon: Sun },
                { value: "dark", label: "Dark Mode", icon: Moon },
                { value: "system", label: "System Default", icon: null },
              ] as const).map((opt) => {
                const Icon = opt.icon;
                const selected = form.themeMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setField("themeMode", opt.value);
                      applyAppearance(form.themeColor, opt.value);
                    }}
                    className={`inline-flex items-center gap-2 rounded-[10px] border px-4 py-2.5 text-[12px] font-semibold cursor-pointer transition-colors ${
                      selected
                        ? "border-[var(--primary-color)] bg-[var(--primary-color)] text-white"
                        : "border-[rgba(22,50,79,0.15)] bg-white text-[#16324F] hover:bg-[#F4F2EA]"
                    }`}
                    style={selected ? { backgroundColor: form.themeColor, borderColor: form.themeColor, color: contrastText(form.themeColor) } : undefined}
                  >
                    {Icon ? <Icon className="h-3.5 w-3.5" /> : null}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-[12px] font-semibold text-[#0D2135]">Accent color</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {PRESET_COLORS.map((color) => {
                const selected = normalizeHex(form.themeColor) === normalizeHex(color.value);
                return (
                  <button
                    key={color.value}
                    type="button"
                    aria-label={`${color.name} accent color`}
                    title={color.name}
                    onClick={() => {
                      setField("themeColor", color.value);
                      applyAppearance(color.value, form.themeMode);
                    }}
                    className={`relative h-9 w-9 rounded-full border-2 cursor-pointer transition-transform hover:scale-105 ${
                      selected ? "border-[#0D2135] ring-2 ring-offset-2 ring-[#0D2135]/20" : "border-transparent"
                    }`}
                    style={{ backgroundColor: color.value }}
                  >
                    {selected ? <Check className="absolute inset-0 m-auto h-4 w-4" style={{ color: contrastText(color.value) }} /> : null}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex items-center gap-3">
              <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#16324F]">
                <span>Custom color</span>
                <input
                  type="color"
                  value={normalizeHex(form.themeColor)}
                  onChange={(e) => {
                    const next = normalizeHex(e.target.value);
                    setField("themeColor", next);
                    applyAppearance(next, form.themeMode);
                  }}
                  className="h-9 w-14 cursor-pointer rounded border border-[rgba(22,50,79,0.15)] bg-white p-1"
                  aria-label="Custom accent color"
                />
              </label>
              <span className="text-[11px] text-[#7D8EA1] tabular-nums">{normalizeHex(form.themeColor).toUpperCase()}</span>
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            disabled={savingAppearance}
            onClick={() => void saveAppearance()}
            className="rounded-[10px] bg-[#16324F] px-5 py-2.5 text-[12px] font-semibold text-white hover:bg-[#0D2135] cursor-pointer disabled:opacity-50"
          >
            {savingAppearance ? "Saving..." : "Save Appearance"}
          </button>
        </div>
      </section>

      {/* Account details (existing feature preserved) */}
      <section data-tour="profile-fields" className="mt-6 rounded-2xl bg-white p-6 hairline-border shadow-sm">
        <p className="text-[13px] font-semibold text-[#0D2135]">Account details</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {([
            ["Display name", "displayName"],
            ["Full name", "fullName"],
            ["Campus / department", "campusDepartment"],
            ["Program", "program"],
            ["Position", "position"],
          ] as const).map(([label, key]) => (
            <label key={key} className="block">
              <span className="text-[11px] font-semibold text-[#4A6580]">{label}</span>
              <input
                value={form[key] ?? ""}
                onChange={(e) => setField(key, e.target.value)}
                className="mt-1 w-full rounded-[8px] hairline-border bg-white px-3 py-2 text-[13px] text-[#16324F]"
              />
            </label>
          ))}
          <label className="block">
            <span className="text-[11px] font-semibold text-[#4A6580]">Email</span>
            <input
              value={form.email}
              disabled={!profile.canChangeCredentials}
              onChange={(e) => setField("email", e.target.value)}
              className="mt-1 w-full rounded-[8px] hairline-border bg-white px-3 py-2 text-[13px] text-[#16324F] disabled:bg-[#F4F2EA] disabled:text-[#7D8EA1]"
            />
          </label>
          {profile.canChangeCredentials && form.email !== profile.email ? (
            <label className="block">
              <span className="text-[11px] font-semibold text-[#4A6580]">Current password (to change email)</span>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 w-full rounded-[8px] hairline-border bg-white px-3 py-2 text-[13px] text-[#16324F]"
              />
            </label>
          ) : null}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void requestPasswordChange()}
            className="text-[12px] font-semibold text-[#16324F] underline underline-offset-2 cursor-pointer"
          >
            Request password change email
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveProfile()}
            className="rounded-[12px] bg-[#16324F] px-6 py-3 text-[14px] font-semibold text-white hover:bg-[#0D2135] cursor-pointer disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save changes"}
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={confirmRemoveAvatar}
        title="Remove your profile photo?"
        message="Your current profile photo will be deleted from storage. You can upload a new one later."
        confirmLabel="Remove photo"
        destructive
        onCancel={() => setConfirmRemoveAvatar(false)}
        onConfirm={async () => {
          setConfirmRemoveAvatar(false);
          await removeAvatar();
        }}
      />
    </main>
  );
}
