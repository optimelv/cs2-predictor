import { useState } from "react";
import { rosterPortrait, extraPortrait } from "@/lib/roster";
import { playerPortraitFor } from "../../docs/lib/player-portraits.js";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { type Player } from "@/lib/data";
// Only first-party assets with an established identity mapping are bundled.
const bundledPortraits: Record<string, string> = {
  "hltv:11893": "zywoo.jpg",
  "hltv:21167": "donk.jpg",
  "hltv:19230": "m0nesy.png",
  "hltv:16693": "flamez.jpg",
  "hltv:11816": "ropz.jpg",
  "hltv:13776": "jame.jpg",
  "hltv:3741": "niko.png",
  "hltv:7938": "xantares.jpg",
};
export function Portrait({ player }: { player: Player }) {
  const file = bundledPortraits[player.player_id];
  const [failed, setFailed] = useState<string[]>([]);
  const ref = rosterPortrait(player);
  const alternate = extraPortrait(player)?.src;
  const src = [
    file ? "/assets/players/" + file : undefined,
    ref?.src?.includes("/media/avatars/") ? undefined : ref?.src,
    player.provider_image,
    alternate,
    playerPortraitFor(player)?.src,
  ].find((candidate) => !!candidate && !failed.includes(candidate));
  return (
    <Avatar
      className="player-portrait"
      data-thumbnail={src?.includes("/media/avatars/") || undefined}
      aria-hidden="true"
      data-bundled={src?.startsWith("/assets/players/") ?? false}
    >
      {src && (
        <AvatarImage
          keepMounted
          src={src}
          onLoadingStatusChange={(status) => {
            if (status === "error")
              setFailed((old) => (old.includes(src) ? old : [...old, src]));
          }}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
        />
      )}
      <AvatarFallback>
        {player.nickname.slice(0, 2).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}
