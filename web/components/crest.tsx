import { useEffect, useState } from "react";
import { teamKey } from "@/lib/data";
const logoFiles = new Set(
  "3dmax 9z astralis aurora b8 betboom big eyeballers falcons flyquest furia fut g2 gamerlegion legacy lynn_vision m80 mibr monte mouz natus_vincere navi nemesis ninjas_in_pyjamas pain parivision sinners spirit the_mongolz tyloo vitality".split(
    " ",
  ),
);
const alternate: Record<string, string> = {
  nip: "ninjas_in_pyjamas",
  "team spirit": "spirit",
  "team vitality": "vitality",
  "team falcons": "falcons",
  "g2 esports": "g2",
  "fut esports": "fut",
  "pain gaming": "pain",
  "the mongolz": "the_mongolz",
  themongolz: "the_mongolz",
  "betboom team": "betboom",
  "aurora gaming": "aurora",
};

export function Crest({ name, src }: { name: string; src?: string }) {
  const key = teamKey(name);
  const file = alternate[key] || key.replaceAll(" ", "_");
  const local = logoFiles.has(file);
  if (local)
    src = "/assets/logos/" + file + (file === "sinners" ? ".svg" : ".png");
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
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
      aria-hidden="true"
    >
      {src && !failed ? (
        <img
          src={src.startsWith("./") ? "/" + src.slice(2) : src}
          alt=""
          onError={() => setFailed(true)}
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
