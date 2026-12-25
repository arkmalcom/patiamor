import { describe, expect, it } from 'vitest';
import { judge, nameFor, placeFor, storyFrom } from '../src/feeds/listing';
import { AllowanceSpent, factsIn, readPost, type Reading } from '../src/feeds/read';
import { placeById, placesNamed } from '../src/places';

// What a post says and what its listing gets (feeds/read.ts, feeds/listing.ts), with the model's answers written by
// hand: its quotes are checked against the caption, so these are about what the code lets through.

const POSTED = '2026-12-10T15:00:00Z';
type Fact = [fact: string, words: string, value?: string];
/** What the app keeps from an answer that quotes `facts`. */
const read = (caption: string, facts: Fact[] = [], answer: Record<string, unknown> = {}) =>
  factsIn({ kind: 'adoption', sure: true, species: 'perro', count: 1, sex: 'unknown', facts: facts.map(([fact, words, value]) => ({ fact, words, value: value ?? 'si' })), ...answer }, caption, POSTED);

describe('facts need the caption\'s own words', () => {
  it('keeps what the caption says, whatever its accents and capitals, and drops what it does not', () => {
    const r = read('LUNA 🐶 perrita de 8 meses, tamaño mediano. Vacunada!', [
      ['name', 'Luna', 'Luna'],
      ['age', '8 meses', '8 meses'],
      ['size', 'tamano mediano', 'mediano'],
      ['vaccinated', 'vacunada'],
      ['sterilized', 'esterilizada'], // not in the caption
      ['kids', 'le encantan los niños'],
    ], { sex: 'hembra' });
    expect(r).toMatchObject({ name: 'Luna', sex: 'hembra', size: 'mediano', birthDate: '2026-04-10', vaccinated: true, sterilized: false });
    expect(r.goodWith).toEqual({ kids: null, dogs: null, cats: null });
  });

  it('a photo or a guess is not a source: no size word, no size; no sign of the sex, no sex', () => {
    const r = read('Kira busca hogar. Pesa 12 kg y juega mucho.', [['size', 'Pesa 12 kg', 'mediano'], ['energy', 'juega mucho', 'alta']], { sex: 'hembra' });
    expect(r).toMatchObject({ size: null, energy: null, sex: null });
  });

  it('a promise, a condition or a first dose is not done', () => {
    for (const [caption, words] of [
      ['Se entrega con compromiso de esterilización.', 'compromiso de esterilización'],
      ['Cuota que incluye esterilización y vacunas.', 'incluye esterilización y vacunas'],
      ['Se entrega castrado y vacunado.', 'castrado y vacunado'],
      ['Ya tiene su primera vacuna.', 'su primera vacuna'],
      ['Será esterilizada a los 6 meses.', 'esterilizada'],
      ['No está vacunado ni castrado.', 'No está vacunado ni castrado'],
    ] as const)
      expect(read(caption, [['vaccinated', words], ['sterilized', words]]), caption).toMatchObject({ vaccinated: false, sterilized: false });
    expect(read('Todos desparasitados y con su primera vacuna.', [['dewormed', 'desparasitados y con su primera vacuna'], ['vaccinated', 'desparasitados y con su primera vacuna']])).toMatchObject({ dewormed: true, vaccinated: false });
  });

  it('"no lo hemos probado con gatos" is unknown, not no', () => {
    expect(read('No lo hemos probado con gatos. No se lleva con niños.', [['cats', 'No lo hemos probado con gatos', 'no'], ['kids', 'No se lleva con niños', 'no']]).goodWith).toEqual({ kids: false, dogs: null, cats: null });
  });

  it('a wait is not an age, and where it was found is not where it is', () => {
    expect(read('Gris lleva 2 años con nosotros.', [['age', '2 años', '2 anos']]).birthDate).toBeNull();
    expect(read('Tiene 2 años y lleva 1 mes aquí.', [['age', '2 años', '2 anos']]).birthDate).toBe('2024-12-10');
    expect(read('Tienen mes y medio.', [['age', 'mes y medio', '1 mes y medio']]).birthDate).toBe('2026-10-26');
    expect(read('Fue rescatada en Haina.', [['place', 'Haina', 'Haina']]).place).toBeNull();
    expect(read('Está en Villa Mella.', [['place', 'Villa Mella', 'Villa Mella']]).place).toBe('Villa Mella');
  });

  it('for several animals, keeps only what they share', () => {
    const r = read('Kira (hembra, 3 meses) y Max (macho, 5 meses) vacunados', [['name', 'Kira', 'Kira'], ['name', 'Max', 'Max'], ['age', '3 meses', '3 meses'], ['vaccinated', 'vacunados']], { count: 2, sex: 'macho' });
    expect(r).toMatchObject({ name: 'Kira y Max', sex: null, birthDate: null, vaccinated: true });
    expect(read('Dominó y Batata, hermanitos', [['name', 'Dominó y Batata', 'Dominó y Batata']], { count: 2 }).name).toBe('Dominó y Batata');
    expect(read('Canela y sus hermanos', [['name', 'Canela', 'Canela']], { count: 4 }).name).toBeNull();
  });

  it('a phone number or a bare number is never a name', () => {
    expect(read('Perrito, escríbenos al 809-555-1234', [['name', '809-555-1234', '809-555-1234']]).name).toBeNull();
    expect(read('Perrito 8095551234', [['name', '8095551234', '8095551234']]).name).toBeNull();
    expect(read('Perrita 2024', [['name', '2024', '2024']]).name).toBeNull();
    expect(read('Se llama Luna 2 y es buena', [['name', 'Luna 2', 'Luna 2']]).name).toBe('Luna 2');
    for (const written of ['LUNA', 'luna', 'Luna']) expect(read(`${written} te espera`, [['name', written, written]]).name).toBe('Luna');
  });

  it('takes a fact written the short way, and never a word like "gatita" for a name', () => {
    expect(factsIn({ kind: 'adoption', sure: true, species: 'gato', count: 1, facts: [{ words: 'serán medianos', size: 'mediano' }, { words: 'Gatita', fact: 'name', value: 'Gatita' }, null] }, 'Gatita. serán medianos', POSTED)).toMatchObject({ size: 'mediano', name: null });
  });
});

describe('an offer', () => {
  it('says so or describes the animal: a slogan under every post is not one', () => {
    for (const caption of ['Dios la bendiga 🙏 #adoptanocompres #adoptdontshop', 'Rescatada hoy del malecón. ¡Adopta, no compres!', 'Toda victoria deja cicatrices #noCompresAdopta']) expect(read(caption).sure, caption).toBe(false);
    for (const caption of ['¿Te animas a adoptar a Panda? #adoptanocompres', 'Necesitamos un hogar para él', 'Interesados por privado']) expect(read(caption).sure, caption).toBe(true);
    expect(read('Don Pepe, castrado, se lleva con gatos', [['sterilized', 'castrado'], ['cats', 'se lleva con gatos']]).sure).toBe(true);
    expect(read('Rescatada en Villa Mella', [['place', 'Villa Mella', 'Villa Mella']]).sure).toBe(false);
  });
});

describe('a goodbye', () => {
  it('says the animal died: a dog that travels to its new family has not', () => {
    const kind = (caption: string) => read(caption, [], { kind: 'died' }).kind;
    for (const caption of ['Vuela alto, Coco 🌈', 'Hoy partió nuestro viejito', 'Se nos fue Luna', 'Descansa, mi niña']) expect(kind(caption), caption).toBe('died');
    for (const caption of ['Buen viaje, Coco 😭 Te vamos a extrañar', 'Coco vuela a Canadá 😭', 'Hoy partió hacia su nueva vida']) expect(kind(caption), caption).toBe('other');
  });
});

describe('found a home', () => {
  it('needs the words for it, and a reserved animal is neither adopted nor sure', () => {
    expect(read('ADOPTADA 🎉 Luna', [], { kind: 'adopted' }).kind).toBe('adopted');
    expect(read('Luna se fue a su nuevo hogar', [], { kind: 'adopted' }).kind).toBe('adopted');
    expect(read('Luna está feliz hoy', [], { kind: 'adopted' }).kind).toBe('other');
    for (const kind of ['adopted', 'adoption']) expect(read('Coqui está RESERVADO, su familia viene el sábado', [], { kind })).toMatchObject({ kind: 'adoption', sure: false });
    expect(read('Está en proceso de adopción')).toMatchObject({ sure: false });
  });
});

describe('lost and found', () => {
  it('a lost animal back with its own family was not adopted, and one a family appeared for was', () => {
    const kind = (caption: string) => read(caption, [], { kind: 'adopted' }).kind;
    expect(kind('¡APARECIÓ TOBY! 🎉 Ya está en su casa con su familia.')).toBe('lost_found');
    expect(kind('Toby se reencontró con su familia ❤️')).toBe('lost_found');
    expect(kind('¡Apareció una familia para Luna! Hoy duerme en su nueva casa.')).toBe('adopted');
    expect(kind('¡Apareció el hogar perfecto para Luna! Ya tiene familia.')).toBe('adopted');
    expect(kind('Apareció quien la quiere: ya tiene casa.')).toBe('adopted');
    expect(kind('Apareció en la calle y ya fue adoptada, está en su nueva casa.')).toBe('adopted');
  });

  it('a caption that looks for an owner is never sure to be an adoption', () => {
    for (const caption of ['¿De quién es esta gatica? Para entregarla pedimos una foto con ella.', 'Si es tuyo, escríbenos.', 'Buscamos a su dueño.', 'La cuidamos hasta que aparezca su dueña.']) expect(read(caption).sure, caption).toBe(false);
    for (const caption of ['Luna busca su familia para siempre.', 'Su dueña falleció y necesita otra casa.', 'Busca un dueño responsable.']) expect(read(caption).sure, caption).toBe(true);
  });
});

describe('the model\'s answer', () => {
  const env = (content: string | Error) => ({ AI: { run: async () => { if (content instanceof Error) throw content; return { choices: [{ message: { content } }] }; } } as unknown as Ai });
  const post = { caption: '𝗟𝘂𝗻𝗮 busca hogar', postedAt: POSTED, image: null };

  it('reads through a code fence and through "bold" letters', async () => {
    const answer = '```json\n{"kind":"adoption","sure":true,"species":"perro","count":1,"sex":"unknown","facts":[{"words":"Luna","fact":"name","value":"Luna"}]}\n```';
    expect(await readPost(env(answer), post)).toMatchObject({ kind: 'adoption', name: 'Luna' });
  });

  it('throws on half an answer or an unknown kind, and tells a spent allowance apart', async () => {
    await expect(readPost(env('{"kind":"adoption","facts":[{"wor'), post)).rejects.toThrow();
    await expect(readPost(env('{"kind":"puppy"}'), post)).rejects.toThrow('unreadable');
    await expect(readPost(env(new Error('4006: you have used up your daily free allocation of 10,000 neurons')), post)).rejects.toBeInstanceOf(AllowanceSpent);
  });
});

const reading = (over: Partial<Reading> = {}): Reading => ({
  kind: 'adoption', sure: true, species: 'perro', count: 1, name: null, sex: null, size: null, energy: null, birthDate: null,
  vaccinated: false, sterilized: false, dewormed: false, goodWith: { kids: null, dogs: null, cats: null }, place: null, ...over,
});

describe('what happens to a post', () => {
  it('publishes a clear adoption with a photo, and asks a person about the rest', () => {
    const say = (over: Partial<Reading>, caption = 'Luna busca hogar', photos = 1) => judge(reading(over), caption, photos);
    expect(say({})).toEqual({ do: 'publish' });
    expect(say({ sure: false })).toEqual({ do: 'review', reason: 'unsure' });
    expect(say({}, 'Con tu aporte comen todos.\n\nAdopta un cachorro: 809-555-0134')).toEqual({ do: 'review', reason: 'unsure' });
    expect(say({ name: 'Luna' }, 'Luna busca hogar: 809-555-0134')).toEqual({ do: 'publish' });
    expect(say({ species: null })).toEqual({ do: 'review', reason: 'species' });
    expect(say({ species: 'otro', count: 2 })).toEqual({ do: 'review', reason: 'species' });
    expect(say({ species: 'otro' })).toEqual({ do: 'ignore', reason: 'otro' });
    expect(say({}, undefined, 0)).toEqual({ do: 'review', reason: 'photo' });
    expect(say({}, 'Golden de 2 meses. Precio por interno.')).toEqual({ do: 'review', reason: 'money' });
    for (const caption of ['No se venden, ¡se adoptan!', 'Cuota de adopción RD$1,500', 'No lo vendo, busco una familia']) expect(say({ name: 'Luna' }, caption), caption).toEqual({ do: 'publish' });
    expect(say({ kind: 'adopted' })).toEqual({ do: 'adopted' });
    expect(say({ kind: 'died' })).toEqual({ do: 'died' });
    for (const kind of ['lost_found', 'fundraising', 'sale', 'other'] as const) expect(say({ kind })).toEqual({ do: 'ignore', reason: kind });
  });
});

describe('what a listing gets', () => {
  it('a name, or what to call it', () => {
    expect(nameFor(reading({ name: 'Luna' }), '')).toBe('Luna');
    expect(nameFor(reading({ sex: 'hembra' }), '')).toBe('Perrita');
    expect(nameFor(reading({ species: 'gato' }), '')).toBe('Gatito');
    for (const says of ['3 gatitas buscan hogar', '¡Tres hermanas!']) expect(nameFor(reading({ species: 'gato', count: 3, sex: 'hembra' }), says)).toBe('3 gatitas');
    expect(nameFor(reading({ count: 2 }), 'Ayúdanos a encontrar un hogar para ellos')).toBe('Perritos'); // two in the photo is only a guess
  });

  it('the shelter\'s words, without hashtags, handles, links, numbers or money', () => {
    const story = storyFrom(`Luna 🐶\n\nLlegó flaquita y hoy corre feliz. Es #perrita de casa! Cuota de adopción RD$1,500.\nEscribe al 809-555-0134 o a @patitas. Más en www.patitas.do\nBanreservas 960-1234567-8\n🐾🐾\n\n\nLa entregamos en Santiago.\n#adopta #perrosrd`);
    expect(story).toBe('Luna 🐶\n\nLlegó flaquita y hoy corre feliz. Es perrita de casa!\n\nLa entregamos en Santiago.');
    expect(storyFrom('Estos bebés NO SE VENDEN, se adoptan 💛')).toBe('Estos bebés se adoptan 💛');
    expect(storyFrom('Kira busca un #hogar!\nMírala correr #adoptanocompres❤️ #RD')).toBe('Kira busca un hogar!\nMírala correr');
  });

  it('nothing from the block about donating that some put under every post', () => {
    const block = 'Formulario de adopción\n\n🟢 \u202a+1 (829) 555\u20110134\u202c Ana\n\nAlimenta un perrito del refugio\n\nAportes para su comida\n\nBanco Popular\n812345678\nCuenta Corriente\nFundación Patitas\nRNC 430123456\n\nws +1 809-555-0134';
    expect(storyFrom(`Kira es rápida 🤍\n\n${block}\n\nLe gusta el agua.`)).toBe('Kira es rápida 🤍\n\nLe gusta el agua.');
    expect(storyFrom('Toby te cuenta su historia. Escríbenos al 809-555-0134.')).toBe('Toby te cuenta su historia.');
  });

  it('the sentences on the picture too, when the caption says little', () => {
    expect(storyFrom('Mírala correr 🤍', '¿Adoptarías una perrita\nde tres patas? 🥺\nEditar')).toBe('Mírala correr 🤍\n\n¿Adoptarías una perrita de tres patas? 🥺');
    expect(storyFrom('Luna busca hogar', 'LUNA\n2 AÑOS\nVACUNADA')).toBe('Luna busca hogar'); // labels, already facts of the listing
    expect(storyFrom('', 'LUNA\n2 AÑOS')).toBe('LUNA\n2 AÑOS');
    const long = 'Luna llegó flaquita y hoy corre feliz con los demás. '.repeat(5).trim();
    expect(storyFrom(long, 'Ayúdanos a encontrar un hogar para ella')).toBe(long);
  });

  it('a long story ends at a sentence', () => {
    const story = storyFrom('Esta es una frase de la historia de Luna. '.repeat(40));
    expect(story.length).toBeLessThanOrEqual(700);
    expect(story.endsWith('de Luna.')).toBe(true);
    expect(storyFrom('palabra '.repeat(200))).toMatch(/palabra…$/);
  });

  it('the place it names, when we can tell which one it is; otherwise the shelter\'s', () => {
    const naco = placesNamed('Ensanche Naco')[0].id;
    const at = (words: string | null) => { const p = placeById(placeFor(words, naco))!; return `${p.name}, ${p.municipality}`; };
    expect(at('Villa Mella')).toBe('Villa Mella, Santo Domingo Norte'); // not the one in Tamayo
    expect(at('Santiago')).toBe('Santiago de los Caballeros, Santiago de los Caballeros'); // a town can be far
    expect(at('Haina')).toBe('Bajos de Haina, Bajos de Haina'); // not Tamboril's
    expect(at('Bella Vista, Santiago')).toMatch(/^Bella Vista, .+/);
    for (const words of [null, 'Santo Domingo', 'Zona Oriental', 'Arroyo Hondo']) expect(placeFor(words, naco), String(words)).toBe(naco);
  });
});
