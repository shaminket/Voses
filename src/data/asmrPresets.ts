export type VoiceStyleId = "whisper" | "soft" | "calm";

export type AmbientSoundId = "rain" | "white-noise" | "wind" | "calm-music" | "none";

export interface ScriptTemplate {
  id: string;
  label: string;
  recommendedVoice: VoiceStyleId;
  recommendedAmbient: AmbientSoundId;
  recommendedSpeed: number;
  content: string;
}

export interface VoiceStyleOption {
  id: VoiceStyleId;
  label: string;
  description: string;
  timbre: string;
}

export interface AmbientSoundOption {
  id: AmbientSoundId;
  label: string;
  description: string;
}

export const SCRIPT_TEMPLATES: ScriptTemplate[] = [
  {
    id: "susurro-cercano",
    label: "Susurro cercano",
    recommendedVoice: "whisper",
    recommendedAmbient: "rain",
    recommendedSpeed: 0.9,
    content: `Hola... qué alegría que estés aquí esta noche.

No tienes que hacer nada en este momento. Solo acomódate despacio, deja caer los hombros y escucha cómo se aquieta todo a tu alrededor.

<breath> Respira suavemente conmigo... inhala despacio por la nariz... uno, dos, tres... y suelta el aire muy lento, sin prisa.

Todo lo que ocupó tu mente hoy puede esperar hasta mañana. Aquí solo existe este instante tranquilo, en voz baja, cerca de ti. Estás a salvo, estás en calma... y puedes descansar.`,
  },
  {
    id: "lectura-lenta",
    label: "Lectura lenta",
    recommendedVoice: "soft",
    recommendedAmbient: "wind",
    recommendedSpeed: 0.92,
    content: `Al caer la tarde sobre el valle, la luz se vuelve ámbar y las sombras se alargan con una quietud antigua.

En una pequeña habitación con ventanas de madera, las páginas de un libro descansan abiertas sobre la mesa. El papel conserva un ligero aroma a cedro y a lluvia lejana.

<breath> Afuera, la brisa recorre despacio las copas de los pinos, moviendo las ramas con un compás pausado y constante. No hay relojes que apuren la noche, ni pasos en el sendero.

Cada minuto transcurre con suavidad, como agua clara deslizándose sobre piedras pulidas, invitando a la mente a soltar sus pensamientos y a permanecer en silencio.`,
  },
  {
    id: "guia-dormir",
    label: "Guía para dormir",
    recommendedVoice: "calm",
    recommendedAmbient: "calm-music",
    recommendedSpeed: 0.85,
    content: `Cierra los ojos suavemente y siente el peso agradable de tu cuerpo sobre la cama.

Lleva tu atención hacia tu frente... y deja que se relaje por completo. Afloja el entrecejo, suaviza la mandíbula y permite que la lengua descanse en calma.

<breath> Toma una inhalación lenta y profunda... mantén el aire un instante... y exhala despacio, dejando que tus hombros se hundan un poco más en la almohada.

Siente ahora tus brazos pesados y tibios, tus manos completamente abiertas y tranquilas. Con cada exhalación, el cuerpo se vuelve más sereno, más ligero y más listo para entrar en un sueño profundo y reparador.`,
  },
];

export const VOICE_STYLES: VoiceStyleOption[] = [
  {
    id: "whisper",
    label: "Susurro íntimo",
    description: "Cercano al micrófono, aireado y delicado",
    timbre: "Aireado · Cálido",
  },
  {
    id: "soft",
    label: "Voz suave pausada",
    description: "Cadencia baja, aterciopelada y sin prisa",
    timbre: "Suave · Pausado",
  },
  {
    id: "calm",
    label: "Tono calmado",
    description: "Narración serena, profunda y envolvente",
    timbre: "Profundo · Estable",
  },
];

export const AMBIENT_SOUNDS: AmbientSoundOption[] = [
  {
    id: "rain",
    label: "Lluvia suave",
    description: "Gotas finas sobre el cristal en la noche",
  },
  {
    id: "white-noise",
    label: "Ruido blanco",
    description: "Textura acústica sedosa y uniforme",
  },
  {
    id: "wind",
    label: "Viento",
    description: "Brisa nocturna lenta entre los árboles",
  },
  {
    id: "calm-music",
    label: "Música tranquila",
    description: "Armonía ambiental cálida en respiración lenta",
  },
  {
    id: "none",
    label: "Silencio",
    description: "Solo la voz del estudio sin fondo",
  },
];
