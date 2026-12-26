const logoFiles = new Set(
  "3dmax 9z astralis aurora b8 betboom big eyeballers falcons flyquest furia fut g2 gamerlegion legacy lynn_vision m80 mibr monte mouz natus_vincere navi nemesis ninjas_in_pyjamas pain parivision sinners spirit the_mongolz tyloo vitality".split(
    " ",
  ),
);
const alternate = {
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

export function bundledCrest(key) {
  const file = alternate[key] || key.replaceAll(" ", "_");
  return logoFiles.has(file)
    ? "/assets/logos/" + file + (file === "sinners" ? ".svg" : ".png")
    : undefined;
}
