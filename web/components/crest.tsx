import { useState } from "react";
import { teamKey } from "@/lib/data";
import { bundledCrest } from "../../docs/lib/team-artwork.js";
export function Crest({ name, src }: { name: string; src?: string }) {
  const local = bundledCrest(teamKey(name));
  src = local || src;
  const [failed, setFailed] = useState<string>();
  const initials = name
    .split(/\s+/)
    .map((s) => s[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
  // Original artwork is never flattened into a monochrome rectangle.
  return (
    <span
      className="crest"
      data-art={local ? "club" : "source"}
      data-mark={local?.split("/").pop()?.split(".")[0]}
      aria-hidden="true"
    >
      {src && failed !== src ? (
        <img
          src={src.startsWith("./") ? "/" + src.slice(2) : src}
          alt=""
          onError={() => setFailed(src)}
          decoding="async"
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
