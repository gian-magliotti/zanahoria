"use client";
import { useState } from "react";
import { photoProblem, type Photo, shrinkPhoto } from "@/lib/image";

/** Chooses one picture of the event and shows it the way buyers will see it. */
export function PhotoPicker({
  label,
  hint,
  shape,
  photo,
  current = null,
  onChange,
}: {
  label: string;
  hint: string;
  shape: "wide" | "square";
  photo: Photo | null;
  /** The picture it has now, to replace it. */
  current?: string | null;
  onChange: (p: Photo | null) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const shown = photo?.preview ?? current;

  async function pick(file: File | undefined) {
    if (!file) return;
    const problem = photoProblem(file);
    setError(problem);
    if (problem) return;
    try {
      onChange(await shrinkPhoto(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that photo.");
    }
  }

  return (
    <div className={`photo-picker ${shape}`}>
      <span className="label">{label}</span>
      <label className="photo-drop">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shown} alt={`${label} preview`} />
        ) : (
          <span>
            <strong>Choose an image</strong>
            <small>{hint}</small>
          </span>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label={shown ? `Change ${label.toLowerCase()}` : `Choose ${label.toLowerCase()}`}
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = ""; // choosing the same file again still counts
          }}
        />
      </label>
      {photo && (
        <button type="button" className="btn small" onClick={() => onChange(null)}>
          {current ? "Keep the old one" : "Remove"}
        </button>
      )}
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}
