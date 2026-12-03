import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, LockKeyhole, Trash2 } from "lucide-react";
import { useAuth } from "../PortalContext";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";

const MAX_AVATAR_BYTES = 25 * 1024 * 1024;
const CHUNK_BYTES = 2 * 1024 * 1024;
const ACCEPTED: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

type Profile = {
  displayName: string;
  fullName: string;
  campusDepartment: string;
  program: string;
  position: string;
  email: string;
  avatarPath: string | null;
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
  canChangeCredentials: false,
};

export function ProfilePage() {
  const navigate = useNavigate();
  const { pushToast } = useAuth();
  const [profile, setProfile] = useState<Profile>(EMPTY);
  const [form, setForm] = useState<Profile>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemoveAvatar, setConfirmRemoveAvatar] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/profile", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error("load");
      setProfile(data.profile as Profile);
      setForm(data.profile as Profile);
    } catch {
      pushToast("Could not load profile", "Please refresh and try again.", "error");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  function setField(key: keyof Profile, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function save() {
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
      if (!res.ok || !data.ok) throw new Error(data.message ?? "save");
      setNotice("Profile saved.");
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
      if (!res.ok || !data.ok) throw new Error(data.message ?? "request");
      setNotice("Check your email for a Change password button.");
    } catch (error) {
      pushToast("Could not send email", error instanceof Error ? error.message : "Try again.", "error");
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    if (!ACCEPTED[file.type]) {
      pushToast("Unsupported image", "Use JPG, PNG, WEBP, or GIF.", "error");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      pushToast("Image too large", "The maximum avatar size is 25 MB.", "error");
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(file));
    setPendingFile(file);
  }

  async function uploadAvatar() {
    if (!pendingFile) return;
    setSaving(true);
    try {
      const claim = await fetch("/api/profile/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          fileName: pendingFile.name,
          mimeType: pendingFile.type,
          sizeBytes: pendingFile.size,
        }),
      });
      const claimData = await claim.json();
      if (!claim.ok || !claimData.ok) throw new Error(claimData.message ?? "claim");

      const storagePath = claimData.storagePath as string;
      const total = pendingFile.size;
      for (let offset = 0; offset < total; offset += CHUNK_BYTES) {
        const chunk = pendingFile.slice(offset, Math.min(offset + CHUNK_BYTES, total));
        const res = await fetch("/api/profile/avatar", {
          method: "PUT",
          headers: {
            "x-smartgov-path": storagePath,
            "x-smartgov-offset": String(offset),
            "x-smartgov-total": String(total),
          },
          body: chunk,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.message ?? "upload");
      }

      const commit = await fetch("/api/profile/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "commit", storagePath }),
      });
      const commitData = await commit.json().catch(() => ({}));
      if (!commit.ok || !commitData.ok) throw new Error(commitData.message ?? "commit");
      setPendingFile(null);
      setNotice("Profile photo updated.");
      await load();
    } catch (error) {
      pushToast("Upload failed", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function removeAvatar() {
    setSaving(true);
    try {
      const res = await fetch("/api/profile/avatar", { method: "DELETE" });
      if (!res.ok) throw new Error("delete");
      setPreview(null);
      setPendingFile(null);
      await load();
    } catch {
      pushToast("Could not remove photo", "Please try again.", "error");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-10">
        <div className="h-8 w-48 animate-pulse rounded bg-[#F4F2EA]" />
        <div className="mt-6 h-64 animate-pulse rounded-[16px] bg-[#F4F2EA]" />
      </main>
    );
  }

  const avatarSrc = preview ?? (profile.avatarPath ? `/api/profile/avatar?path=${encodeURIComponent(profile.avatarPath)}` : null);

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <div data-tour="profile-header" className="flex items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Account</p>
          <h1 className="font-serif-title text-[28px] font-semibold text-[#0D2135]">Your profile</h1>
          <p className="mt-1 text-[13px] text-[#4A6580]">Keep your identity and contact details current.</p>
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
      <section data-tour="profile-avatar" className="mt-6 rounded-[16px] bg-white p-6 hairline-border">
        <div className="flex items-center gap-5">
          <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#16324F] text-[22px] font-semibold text-[#E7D3A1]">
            {avatarSrc ? (
              <img src={avatarSrc} alt="Profile preview" className="h-full w-full object-cover" />
            ) : (
              form.displayName.slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-[#0D2135]">Profile photo</p>
            <p className="mt-0.5 text-[11px] text-[#7D8EA1]">JPG, PNG, WEBP, or GIF · max 25 MB</p>
            <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[#F4F2EA] px-3 py-2 text-[12px] font-semibold text-[#16324F] hover:bg-[#E7D3A1]/40">
              <Camera className="h-3.5 w-3.5" />
              Choose image
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={chooseFile} />
            </label>
            {pendingFile ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void uploadAvatar()}
                className="ml-2 rounded-[8px] bg-[#16324F] px-3 py-2 text-[12px] font-semibold text-white hover:bg-[#0D2135] cursor-pointer disabled:opacity-50"
              >
                {saving ? "Saving…" : "Upload photo"}
              </button>
            ) : null}
            {profile.avatarPath ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => setConfirmRemoveAvatar(true)}
                className="ml-2 inline-flex items-center gap-1 rounded-[8px] px-2 py-2 text-[12px] font-semibold text-[#A64545] hover:bg-[#FBEAEA] cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            ) : null}
          </div>
        </div>
      </section>
      <section data-tour="profile-fields" className="mt-4 rounded-[16px] bg-white p-6 hairline-border">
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
                value={form[key]}
                onChange={(event) => setField(key, event.target.value)}
                className="mt-1 w-full rounded-[8px] hairline-border bg-white px-3 py-2 text-[13px] text-[#16324F]"
              />
            </label>
          ))}
        </div>
      </section>
      {profile.canChangeCredentials ? (
        <section data-tour="profile-credentials" className="mt-4 rounded-[16px] bg-white p-6 hairline-border">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#0D2135]">
            <LockKeyhole className="h-4 w-4 text-[#A8822F]" /> Credentials
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-[11px] font-semibold text-[#4A6580]">Email address</span>
              <input
                type="email"
                value={form.email}
                onChange={(event) => setField("email", event.target.value)}
                className="mt-1 w-full rounded-[8px] hairline-border bg-white px-3 py-2 text-[13px] text-[#16324F]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold text-[#4A6580]">Current password (to change email)</span>
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                className="mt-1 w-full rounded-[8px] hairline-border bg-white px-3 py-2 text-[13px] text-[#16324F]"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={() => void requestPasswordChange()}
            className="mt-4 rounded-[8px] bg-[#A8822F] px-3 py-2 text-[12px] font-semibold text-white hover:bg-[#8D6C24] cursor-pointer"
          >
            Change password via email
          </button>
        </section>
      ) : null}
      <div className="mt-6 flex items-center justify-end gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="rounded-[8px] bg-[#16324F] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[#0D2135] cursor-pointer disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>

      <ConfirmDialog
        open={confirmRemoveAvatar}
        title="Remove your profile photo?"
        message="Your current profile photo will be deleted. You can upload a new one later."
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
