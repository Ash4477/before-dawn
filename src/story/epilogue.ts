import type { Director } from "../core/director";
import { FLAGS, type Ending } from "../game/rules";
import type { Slide } from "../ui/hud";

/** The closing slides: the ending itself, then what happened to everyone. */
export function epilogueSlides(d: Director, ending: Ending): Slide[] {
  const f = (name: string) => d.state.flag(name);
  const slides: Slide[] = [];

  if (ending === "clear-dawn") {
    slides.push(
      {
        art: "dawn",
        title: "Clear Dawn",
        text: "The broadcast ran for six hours. By noon, soldiers in three garrisons had laid down their visors.",
      },
      {
        art: "radio",
        text: "A ceasefire was signed eleven days later. Captain Dace was arrested on the roof of the Dunmar tower, by her own soldiers.",
      },
    );
  } else if (ending === "last-signal") {
    slides.push(
      { art: "radio", title: "Last Signal", text: "Aren held the stair door for forty minutes. The signal never stopped." },
      {
        art: "grave",
        text: "Sergeant Aren Kol was listed as a deserter. Within a month, the files he carried were front-page news across the Concord.",
      },
    );
  } else {
    slides.push(
      { art: "road", title: "Deserter", text: "Aren walked out of Kestrel as the sun came up, and kept walking." },
      { art: "none", text: "The files never reached a transmitter. The Concord's version of the war stayed the only version, for now." },
    );
  }

  slides.push({
    art: f(FLAGS.gunsSabotaged) ? "dawn" : "fire",
    text: f(FLAGS.gunsSabotaged)
      ? "Dunmar: the dawn strike never came. The guns at Kestrel jammed on the first round."
      : "Dunmar: the dawn strike hit the village square. The well was all that stood.",
  });
  slides.push({
    art: "none",
    text: f(FLAGS.prisonersFreed)
      ? "The prisoners from the rail yard and the village walked home through the fields. Most made it."
      : "The prisoners at Kestrel were listed as “transferred”. Their families are still asking where.",
  });
  slides.push({
    art: "none",
    text: f(FLAGS.lenaHidden)
      ? "Lena Ruh testified at the inquiry, with an eight-year-old boy, fever long gone, holding her hand."
      : "Lena Ruh was logged as a detainee at Kestrel. No record of her release has been found.",
  });
  const theo = d.state.trust("theo");
  slides.push({
    art: "none",
    text:
      ending === "clear-dawn"
        ? "Theo Brandt went home and never wore a visor again. He still jokes, mostly."
        : theo === "high"
          ? "Theo Brandt refused his next deployment. He was discharged quietly."
          : "Theo Brandt was promoted to sergeant that winter.",
  });
  if (f(FLAGS.hospitalEvacuated))
    slides.push({ art: "none", text: "The patients carried out of the Dunmar hospital that night all survived." });
  slides.push({ art: "none", title: "Before Dawn", text: "Thank you for playing." });
  return slides;
}
