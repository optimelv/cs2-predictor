import { organization } from "../../docs/lib/club-aliases.js";
import type { DeskData, Player } from "./desk";
import extraPhotos from "../../docs/data/portrait-index.json";

// URLs only. Club and player identities were matched on the linked roster or player pages.
// Never take a name match on another team as a player ID.
// Tournament substitutes retain their historical affiliation. These are not current roster additions.
const portraits: Record<string, [string, string]> = {
  "fut|coolio": [
    "https://futesports.gg/images/03%20-%20CS2/coolio.png",
    "https://futesports.gg/teams/cs2",
  ],
  "wildcard|fr3nd": [
    "https://prosettings.net/wp-content/uploads/fr3nd-220x220-fitcontain-q99-gb283-s1.webp",
    "https://prosettings.net/players/fr3nd/",
  ],
  "furia|fallen": [
    "https://assets.blast.tv/images/players/db7f1e2c-ccfe-47d5-b005-1bc69519c129?height=384&format=auto",
    "https://blast.tv/cs/team/f239109c/furia",
  ],
  "furia|yuurih": [
    "https://assets.blast.tv/images/players/ffb17d14-27b7-413a-ab09-ba835eae1ad9?height=384&format=auto",
    "https://blast.tv/cs/team/f239109c/furia",
  ],
  "furia|kscerato": [
    "https://assets.blast.tv/images/players/e5d6e5b8-8194-4823-9726-5b8fe39d3afc?height=384&format=auto",
    "https://blast.tv/cs/team/f239109c/furia",
  ],
  "furia|yekindar": [
    "https://assets.blast.tv/images/players/013ea0dd-5940-4e98-b9e3-d55e65f9bfce?height=384&format=auto",
    "https://blast.tv/cs/team/f239109c/furia",
  ],
  "furia|molodoy": [
    "https://assets.blast.tv/images/players/ba6025a1-c494-4593-a23e-049fdc6a5d2c?height=384&format=auto",
    "https://blast.tv/cs/team/f239109c/furia",
  ],
  "1win|artfr0st": [
    "https://assets.blast.tv/images/players/37d5600e-f14c-420a-8ad9-c787243eeaee?height=512&format=auto",
    "https://blast.tv/cs/player/37d5600e/artfr0st",
  ],
  "bc game|s1mple": [
    "https://assets.blast.tv/images/players/f4049f49-7f4b-4f8e-9421-6a1d54ee3b72?height=384&format=auto",
    "https://blast.tv/cs/team/92355c19/gosh",
  ],
  "bc game|magisk": [
    "https://assets.blast.tv/images/players/4a6c5fed-2583-4b9a-9308-8944d6e1e584?height=384&format=auto",
    "https://blast.tv/cs/team/92355c19/gosh",
  ],
  "bc game|senzu": [
    "https://assets.blast.tv/images/players/d17500ea-1e48-47a0-a760-1ea1fce6a302?height=384&format=auto",
    "https://blast.tv/cs/team/92355c19/gosh",
  ],
  // PandaScore player 23805, Tyson Paterson (AU), listed under BC.Game Esports.
  "bc game|asap": [
    "https://cdn-api.pandascore.co/images/player/image/23805/z_yw_lyw_ue_o_cnb_e744_f_ek0_bj.png",
    "https://cdn-api.pandascore.co/images/player/image/23805/z_yw_lyw_ue_o_cnb_e744_f_ek0_bj.png",
  ],
  "bc game|mzinho": [
    "https://assets.blast.tv/images/players/3e0349bd-231e-48cd-a126-09334094bc8c?height=384&format=auto",
    "https://blast.tv/cs/team/92355c19/gosh",
  ],
  "betboom|d1ledez": [
    "https://assets.blast.tv/images/players/34fd70df-8329-41de-a86e-888015616ccf?height=384&format=auto",
    "https://blast.tv/cs/team/809aa7c3/betboom",
  ],
  "betboom|zorte": [
    "https://assets.blast.tv/images/players/d87edf24-2927-4823-b04d-f8dfe959d716?height=384&format=auto",
    "https://blast.tv/cs/team/809aa7c3/betboom",
  ],
  "vitality|jl": [
    "https://assets.blast.tv/images/players/a5fc27eb-e078-475d-9bae-d529d53e95c8?height=512&format=auto",
    "https://blast.tv/cs/player/a5fc27eb/jL",
  ],
  "hotu|dwushka": [
    "https://assets.blast.tv/images/players/46c3ce34-e7f0-4a2f-86ca-9fdd83e15100?height=384&format=auto",
    "https://blast.tv/cs/team/15ee6d30/hotu",
  ],
  "hotu|mizu": [
    "https://assets.blast.tv/images/players/bd16c92e-02b0-4fa7-b8cb-cd61bd460192?height=384&format=auto",
    "https://blast.tv/cs/team/15ee6d30/hotu",
  ],
  "hotu|kade0": [
    "https://assets.blast.tv/images/players/61e62620-8e83-4da4-9250-eb50d987091a?height=384&format=auto",
    "https://blast.tv/cs/team/15ee6d30/hotu",
  ],
  "hotu|frontales": [
    "https://assets.blast.tv/images/players/b57f90d4-ff0a-4612-a32f-b9f88e85d6a1?height=384&format=auto",
    "https://blast.tv/cs/team/15ee6d30/hotu",
  ],
  "astralis|siuhy": [
    "https://assets.blast.tv/images/players/4d0d93bf-c178-4e89-a95b-96b2cce5ef8c?height=384&format=auto",
    "https://blast.tv/cs/team/f12ac737/",
  ],
  "astralis|anlelele": [
    "https://assets.blast.tv/images/players/9b942d4a-d340-4ede-9d17-b6b90ed50de2?height=384&format=auto",
    "https://blast.tv/cs/team/f12ac737/",
  ],
  "mibr|insani": [
    "https://assets.blast.tv/images/players/9148a630-130f-4eb3-acb9-7b31bb58ed8e?height=384&format=auto",
    "https://blast.tv/cs/team/6959ccd1/mibr",
  ],
  "mibr|nqz": [
    "https://assets.blast.tv/images/players/a681017f-218f-4b6a-baf4-5dbd39170a9b?height=384&format=auto",
    "https://blast.tv/cs/team/6959ccd1/mibr",
  ],
  "mibr|venomzera": [
    "https://assets.blast.tv/images/players/54a1f9e9-3667-481c-b012-1ec824c0d68f?height=384&format=auto",
    "https://blast.tv/cs/team/6959ccd1/mibr",
  ],
  "flyquest|alistair": [
    "https://assets.blast.tv/images/players/909f8127-5dde-4939-a21e-3477be62eebe?height=384&format=auto",
    "https://blast.tv/cs/team/beecbf49/flyquest",
  ],
  "flyquest|nettik": [
    "https://assets.blast.tv/images/players/d931fd7f-2f81-4621-a59e-9f704fdd46ad?height=384&format=auto",
    "https://blast.tv/cs/team/beecbf49/flyquest",
  ],
  "flyquest|vexite": [
    "https://assets.blast.tv/images/players/072a6092-04db-4979-9386-e3c862fdc27b?height=384&format=auto",
    "https://blast.tv/cs/team/beecbf49/flyquest",
  ],
  "eternal fire|jottaaa": [
    "https://assets.blast.tv/images/players/1665ecb3-ac8f-4999-994c-2388947ee153?height=384&format=auto",
    "https://blast.tv/cs/team/bf7eca67/eternal-fire",
  ],
  "eternal fire|kvem": [
    "https://assets.blast.tv/images/players/59a8623f-645e-4069-a930-bb0726da88fa?height=384&format=auto",
    "https://blast.tv/cs/team/bf7eca67/eternal-fire",
  ],
  "eternal fire|regali": [
    "https://assets.blast.tv/images/players/b6d84ab2-0f83-40dc-9e0b-e20422e77a8e?height=384&format=auto",
    "https://blast.tv/cs/team/bf7eca67/eternal-fire",
  ],
  "luminosity|lux": [
    "https://assets.blast.tv/images/players/7afa06d5-b6e1-43b7-84af-0f5ead279411?height=512&format=auto",
    "https://blast.tv/cs/player/7afa06d5/lux",
  ],
  "luminosity|azuwu": [
    "https://assets.blast.tv/images/players/9bb695aa-1ad9-4a4a-b29f-533a48b69dac?height=512&format=auto",
    "https://blast.tv/cs/player/9bb695aa/azuwu",
  ],
  "luminosity|yxngstxr": [
    "https://assets.blast.tv/images/players/fb096884-4c50-49d1-8361-6efd6a114e63?height=512&format=auto",
    "https://blast.tv/cs/player/fb096884/yxngstxr",
  ],
  "m80|swisher": [
    "https://assets.blast.tv/images/players/1f3b3b33-5345-4549-afb5-a0e77afc38b1?height=512&format=auto",
    "https://blast.tv/cs/player/1f3b3b33/swisher",
  ],
  "lynn vision|westmelon": [
    "https://assets.blast.tv/images/players/48e0fb98-342e-4656-9a48-1720d1c650be?height=512&format=auto",
    "https://blast.tv/cs/player/48e0fb98/westmelon",
  ],
  "wildcard|nemanha": [
    "https://assets.blast.tv/images/players/26f50b15-7f0e-4b84-8e65-73e3af9b9400?height=512&format=auto",
    "https://blast.tv/cs/player/26f50b15/nemanha",
  ],
  "9z|history": [
    "https://assets.blast.tv/images/players/aa4f38b8-7bf7-4528-9216-2d3aa6985ba8?height=384&format=auto",
    "https://blast.tv/cs/team/15189efb/9z",
  ],
  "chinggis warriors|sk0r": [
    "https://assets.blast.tv/images/players/787bdb39-c3df-4300-a8f3-a0c9e10db5eb?height=384&format=auto",
    "https://blast.tv/cs/team/d6eff2cb/chinggis-warriors",
  ],
  "chinggis warriors|fury5k": [
    "https://assets.blast.tv/images/players/b55f2c25-e240-4fea-b5b2-8784dd84ccec?height=384&format=auto",
    "https://blast.tv/cs/team/d6eff2cb/chinggis-warriors",
  ],
  "chinggis warriors|tikuak": [
    "https://assets.blast.tv/images/players/80a1e9ca-b546-4674-88f6-fbf76272a0df?height=384&format=auto",
    "https://blast.tv/cs/team/d6eff2cb/chinggis-warriors",
  ],
  "dendele|gafolo": [
    "https://assets.blast.tv/images/players/0397dd63-1c0b-4f0f-b96a-3e64a317f0ea?height=384&format=auto",
    "https://blast.tv/cs/team/9992287d/dendele",
  ],
  "dendele|maxxkor": [
    "https://assets.blast.tv/images/players/0b0c630a-56f3-4520-9cce-159d244c162c?height=384&format=auto",
    "https://blast.tv/cs/team/9992287d/dendele",
  ],
  "dendele|rdnzao": [
    "https://assets.blast.tv/images/players/546afb0c-5a7b-4325-b14e-e5f19ad82e02?height=384&format=auto",
    "https://blast.tv/cs/team/9992287d/dendele",
  ],
  "dendele|doc": [
    "https://assets.blast.tv/images/players/5df4c3fc-f84a-4abb-b090-b57e96cde0f8?height=384&format=auto",
    "https://blast.tv/cs/team/9992287d/dendele",
  ],
  "dendele|koala": [
    "https://assets.blast.tv/images/players/858380b4-3615-4a42-a21e-9423cf147393?height=384&format=auto",
    "https://blast.tv/cs/team/9992287d/dendele",
  ],
  "b8|alex666": [
    "https://assets.blast.tv/images/players/74126f83-01a2-4764-998b-978538f3dce9?height=384&format=auto",
    "https://blast.tv/cs/team/7f770d5a/b8",
  ],
  "b8|esenthial": [
    "https://assets.blast.tv/images/players/5b699bcd-1182-4dda-8734-f086688e23f5?height=384&format=auto",
    "https://blast.tv/cs/team/7f770d5a/b8",
  ],
  "b8|kensizor": [
    "https://assets.blast.tv/images/players/53f5c30f-5198-42bf-ae1a-b8c7c579b43c?height=384&format=auto",
    "https://blast.tv/cs/team/7f770d5a/b8",
  ],
  "b8|npl": [
    "https://assets.blast.tv/images/players/31b876df-c6d3-468c-aaa1-b96fb2903a57?height=384&format=auto",
    "https://blast.tv/cs/team/7f770d5a/b8",
  ],
  "b8|s1zzi": [
    "https://assets.blast.tv/images/players/79d225c8-7635-4ae4-81c8-2dc56b9aad4c?height=384&format=auto",
    "https://blast.tv/cs/team/7f770d5a/b8",
  ],
  "big|gr1ks": [
    "https://assets.blast.tv/images/players/bc619d32-df57-44a7-8088-a1ab8e54977a?height=384&format=auto",
    "https://blast.tv/cs/team/37c24005/big",
  ],
  "fnatic|jambo": [
    "https://cf-img.fnatic.com/cdn-cgi/image/dpr=1,fit=contain,format=auto,height=500,width=1536/https://cdn.sanity.io/images/5gii1snx/production/23ac7fca207942ab1fce07ff759fd69a5b926cfa-2832x2832.jpg",
    "https://fnatic.com/esports/counter-strike",
  ],
  "fnatic|jackasmo": [
    "https://cf-img.fnatic.com/cdn-cgi/image/dpr=1,fit=contain,format=auto,height=500,width=1536/https://cdn.sanity.io/images/5gii1snx/production/340bb2280fd1de38f027385fafdfbe99eadfc0ca-2000x2000.png",
    "https://fnatic.com/esports/counter-strike",
  ],
  "fnatic|cairne": [
    "https://cf-img.fnatic.com/cdn-cgi/image/dpr=1,fit=contain,format=auto,height=500,width=1536,trim=140;0;140;0/https://cdn.sanity.io/images/5gii1snx/production/668afc93f560f60ce7f6c39b2fac1c726cd332c8-1122x1402.png",
    "https://fnatic.com/esports/counter-strike",
  ],
  "fnatic|mazay": [
    "https://cf-img.fnatic.com/cdn-cgi/image/dpr=1,fit=contain,format=auto,height=500,width=1536,trim=140;0;140;0/https://cdn.sanity.io/images/5gii1snx/production/b7e9aa2e340d7ec47fcf10871123ef2e6cb9fae9-1122x1402.png",
    "https://fnatic.com/esports/counter-strike",
  ],
  "heroic|nilo": [
    "https://framerusercontent.com/images/1n1p4hfmeMbaHTcAP9IJAzI6Muo.png?width=1800&height=2700",
    "https://heroic.gg/tm-p/counter-strike-2",
  ],
  "heroic|chr1zn": [
    "https://framerusercontent.com/images/WzJacKzK46ifZRY9Vll0dJpmNQE.png?width=1800&height=2700",
    "https://heroic.gg/tm-p/counter-strike-2",
  ],
  "sinners|kisserek": [
    "https://www.sinners.gg/images/kisserek.webp",
    "https://www.sinners.gg/en/teams",
  ],
  "sinners|stressarn": [
    "https://www.sinners.gg/images/stressarN.webp",
    "https://www.sinners.gg/en/teams",
  ],
  "betboom|magnojez": [
    "https://assets.blast.tv/images/players/757d8498-178b-40b8-bd07-04505739ca14?height=384&format=auto",
    "https://blast.tv/cs/team/809aa7c3/betboom",
  ],
  "betboom|s1ren": [
    "https://assets.blast.tv/images/players/ca634778-1e01-4452-9454-b6221ac429cb?height=384&format=auto",
    "https://blast.tv/cs/team/809aa7c3/betboom",
  ],
  "astralis|ryu": [
    "https://assets.blast.tv/images/players/ab862df1-957b-49cf-978c-ad4d17500859?height=384&format=auto",
    "https://blast.tv/cs/team/f12ac737/",
  ],
  "astralis|staehr": [
    "https://assets.blast.tv/images/players/d565f74e-e082-4354-abb5-a801d130fcb0?height=384&format=auto",
    "https://blast.tv/cs/team/f12ac737/",
  ],
  "chinggis warriors|cool4st": [
    "https://assets.blast.tv/images/players/2fb050dd-472a-46da-a427-0a0a5a28ce2d?height=384&format=auto",
    "https://blast.tv/cs/team/d6eff2cb/chinggis-warriors",
  ],
  "liquid|jorko": [
    "https://assets.blast.tv/images/players/f5912c0e-7bc8-4f42-8fd5-198a6e7505d2?height=384&format=auto",
    "https://blast.tv/cs/team/b75bce93/team-liquid",
  ],
  "faze|neityu": [
    "https://assets.blast.tv/images/players/3dc75564-f07d-461e-8faf-1093879b3d77?height=384&format=auto",
    "https://blast.tv/cs/team/e810f8c5/",
  ],
  "faze|jcobbb": [
    "https://assets.blast.tv/images/players/558bb5ad-2fe8-44f1-a782-56c3cb7857e6?height=384&format=auto",
    "https://blast.tv/cs/team/e810f8c5/",
  ],
  "faze|jboen": [
    "https://assets.blast.tv/images/players/195eeaed-0be7-4287-9d68-139984079211?height=384&format=auto",
    "https://blast.tv/cs/team/e810f8c5/",
  ],
  "imperial|decenty": [
    "https://assets.blast.tv/images/players/84578e8b-86ed-4811-81d5-81debcef7728?height=384&format=auto",
    "https://blast.tv/cs/team/7b4882d3/imperial",
  ],
  "imperial|noway": [
    "https://assets.blast.tv/images/players/b04faa8b-4450-4db2-83cf-b41354876ba2?height=384&format=auto",
    "https://blast.tv/cs/team/7b4882d3/imperial",
  ],
  "imperial|saadzin": [
    "https://assets.blast.tv/images/players/0cae7562-13a5-4ea2-967d-2f53bfb34859?height=384&format=auto",
    "https://blast.tv/cs/team/7b4882d3/imperial",
  ],
  "9z|luchov": [
    "https://assets.blast.tv/images/players/e7702985-617f-4e72-894b-b89fd63fba6f?height=384&format=auto",
    "https://blast.tv/cs/team/15189efb/9z",
  ],
};
// The photo directory is keyed by both the team and the nickname. A directory
// thumbnail is a fallback after the original team or provider photograph.
export function extraPortrait(player: Player) {
  const key =
    organization(player.team_name) + "|" + player.nickname.toLowerCase();
  const pair = (extraPhotos as Record<string, string[]>)[key];
  return pair ? { src: pair[0], source: pair[1] } : undefined;
}
export function rosterPortrait(player: Player) {
  const pair =
    portraits[
      organization(player.team_name) + "|" + player.nickname.toLowerCase()
    ];
  return pair ? { src: pair[0], source: pair[1] } : extraPortrait(player);
}
type Entry = {
  members: string[];
  label: string;
  asOf?: string;
  source?: string;
};
const major: Record<string, [string[], string]> = {
  astralis: [
    ["phzy", "ryu", "siuhy", "Staehr", "Anlelele"],
    "https://blast.tv/cs/team/f12ac737/",
  ],
  "bc game": [
    ["s1mple", "Magisk", "asap", "Senzu", "mzinho"],
    "https://pley.gg/cs2/pgl-lock-the-singapore-rosters-apex-in-for-jl-bntet-at-gosh/",
  ],
  "chinggis warriors": [
    ["sk0R", "ROUX", "cool4st", "fury5k", "tikuak"],
    "https://esportnow.gg/cs2/news/pgl-major-singapore-teams-all-32-invites",
  ],
  imperial: [
    ["chelo", "VINI", "decenty", "noway", "saadzin"],
    "https://blast.tv/cs/team/7b4882d3/imperial",
  ],
  faze: [
    ["frozen", "Twistzz", "Neityu", "jcobbb", "JBOEN"],
    "https://blast.tv/cs/team/e810f8c5/",
  ],
};

export function rosterFor(data: DeskData, name: string, profiles?: Player[]) {
  const key = organization(name),
    vrs = data.snapshot.coverage.vrs;
  const ranking =
    vrs?.teams?.filter((t) => organization(t.team_name) === key) || [];
  const official = ranking.length === 1 ? ranking[0].players : undefined;
  const club = data.circuit?.teams
    .filter(
      (t) =>
        t?.name && Array.isArray(t.players) && organization(t.name) === key,
    )
    .sort((a, b) => b.players.length - a.players.length)[0];
  const affiliations =
    profiles ?? data.players.filter((p) => organization(p.team_name) === key);
  const event = Object.hasOwn(major, key) ? major[key] : undefined;
  const supplied = club?.players
    .filter((p) => typeof p?.name === "string" && p.name)
    .map((p) => p.name);
  // A dated tournament roster stays separate from a Valve core of fewer than five.
  const entry: Entry =
    official?.length === 5
      ? {
          members: official,
          label: "Valve Regional Standings",
          asOf: vrs?.as_of,
        }
      : event &&
          (supplied?.length !== 5 ||
            (official?.length === 4 && vrs?.as_of === "2026-12-07")) &&
          (!official?.length || (vrs?.as_of || "") <= "2026-12-07")
        ? { members: event[0], label: "Singapore Major 2026", source: event[1] }
        : official?.length
          ? {
              members: official,
              label: "Valve Regional Standings",
              asOf: vrs?.as_of,
            }
          : supplied?.length
            ? {
                members: supplied,
                label: "PandaScore",
                asOf: data.circuit?.checked_at_utc,
              }
            : {
                members: affiliations.map((p) => p.nickname),
                label: "Last known affiliations",
              };
  const members: Player[] = entry.members.map((nickname) => {
    const same = (n: string) => n.toLowerCase() === nickname.toLowerCase();
    const source = club?.players.find((p) => p?.name && same(p.name));
    const profiles = affiliations.filter((p) => same(p.nickname));
    const profile = profiles.length === 1 ? profiles[0] : undefined;
    const provider_image = source?.image_url?.startsWith(
      "https://cdn-api.pandascore.co/images/player/image/" + source.id + "/",
    )
      ? source.image_url
      : undefined;
    if (profile)
      return {
        ...profile,
        nickname,
        provider_image: provider_image ?? profile.provider_image,
      };
    return {
      player_id: "roster:" + key + ":" + nickname.toLowerCase(),
      team_name: name,
      nickname,
      provider_id: source?.id,
      provider_image,
      roster: { label: entry.label, asOf: entry.asOf, source: entry.source },
    };
  });
  return { ...entry, members, officialCount: official?.length };
}

// The Major archive uses the extended handles. Keep these matches team-specific.
export function participantKey(team: string | undefined, nickname: string) {
  const name = nickname.toLowerCase();
  const club = organization(team);
  if (club === "100 thieves" && name === "dev1ce") return "device";
  if (club === "the mongolz" && name === "techno4k") return "techno";
  return name;
}

export function rosterDirectory(data: DeskData) {
  const names = new Map<string, string>();
  for (const t of data.circuit?.teams || [])
    if (t?.name) names.set(organization(t.name), t.name);
  for (const t of data.snapshot.coverage.vrs?.teams || [])
    if (t?.team_name) names.set(organization(t.team_name), t.team_name);
  const additional = new Map<string, Player>();
  const byClub = new Map<string, Player[]>();
  for (const player of data.players) {
    const club = organization(player.team_name);
    const group = byClub.get(club);
    if (group) group.push(player);
    else byClub.set(club, [player]);
  }
  for (const [club, name] of names) {
    for (const player of rosterFor(data, name, byClub.get(club) ?? []).members)
      if (player.roster) additional.set(player.player_id, player);
  }
  for (const row of data.participants || []) {
    const club = organization(row.team_name);
    const nick = participantKey(club, row.nickname);
    if (
      byClub.get(club)?.some((p) => participantKey(club, p.nickname) === nick)
    )
      continue;
    const id = "roster:" + club + ":" + nick;
    if (!additional.has(id))
      additional.set(id, {
        player_id: id,
        nickname: row.nickname,
        team_name: row.team_name,
        roster: { label: row.label, asOf: row.asOf },
      });
  }
  return [...data.players, ...additional.values()];
}
