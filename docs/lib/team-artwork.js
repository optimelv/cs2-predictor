const logoFiles = new Set(
  "faze liquid fnatic luminosity heroic nemiga imperial 100_thieves 1win eternal_fire hotu chinggis_warriors wildcard dendele_cs gosh the_one bb_team pvision 3dmax 9z astralis aurora b8 betboom big eyeballers falcons flyquest furia fut g2 gamerlegion legacy lynn_vision m80 mibr monte mouz natus_vincere navi nemesis ninjas_in_pyjamas pain parivision sinners spirit the_mongolz tyloo vitality".split(
    " ",
  ),
);
const alternate = {
  navi: "natus_vincere",
  "team liquid": "liquid",
  "faze clan": "faze",
  "sinners esports": "sinners",
  "luminosity gaming": "luminosity",
  "1win team": "1win",
  "legacy cs": "legacy",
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

const vectors = new Set(["mouz", "natus_vincere", "furia", "liquid", "astralis", "sinners"]);
export function bundledCrest(key) {
  const file = alternate[key] || key.replaceAll(" ", "_");
  return logoFiles.has(file)
    ? "/assets/logos/" + file + (vectors.has(file) ? ".svg" : ".png")
    : undefined;
}
