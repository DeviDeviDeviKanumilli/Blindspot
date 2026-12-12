type LocalTranslator = {
  translate: (s: string) => Promise<string>;
  destroy: () => void;
};
type Factory = {
  availability: (opts: object) => Promise<string>;
  create: (opts: object) => Promise<LocalTranslator>;
};
export async function draftLanguage(
  locale: string,
  labels: Record<string, string> = {},
): Promise<Record<string, string>> {
  const api = (window as Window & { Translator?: Factory }).Translator;
  const opts = { sourceLanguage: "en", targetLanguage: locale };
  if (!api || (await api.availability(opts)) !== "available")
    throw Error(
      "No installed translation model for this language. Use a bundled language or install the model in your browser.",
    );
  const translator = await api.create(opts);
  try {
    const pack: Record<string, string> = {};
    for (const [key, value] of Object.entries(labels))
      pack[key] = await translator.translate(value);
    return pack;
  } finally {
    translator.destroy();
  }
}
