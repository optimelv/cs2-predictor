import { useState } from "react";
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
  const [failed, setFailed] = useState("");
  const primary = file ? "/assets/players/" + file : player.provider_image;
  const src =
    primary && primary !== failed ? primary : playerPortraitFor(player)?.src;
  return (
    <Avatar className="player-portrait" data-bundled={!!file}>
      <AvatarImage
        src={src}
        onError={() => {
          if (primary && src === primary) setFailed(primary);
        }}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
      />
      <AvatarFallback>
        {player.nickname.slice(0, 2).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}
