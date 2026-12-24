import { isoIn } from '../auth/crypto';
import { FeedError, type FeedPost, type ReadFeed } from './source';

// A made-up feed that stands in for Instagram where there is no token and this isn't production, so the whole
// path (reading, review, claiming) can be tried before Instagram is connected. Every account, shelter and post
// here is fictional. Photos are the sample ones the web app ships: "sample:/perros/x.jpg" is read from ASSETS.
// For claims: the bio of huellas.sol.ejemplo always has the code being checked, patas.nube.ejemplo's never does.

/** `daysAgo` becomes a date when the feed is read: while a Worker loads its modules, the clock reads 1970. */
const post = (account: string, n: number, daysAgo: number, caption: string, ...photos: string[]) => ({
  id: `sample-${account}-${n}`,
  url: `https://www.instagram.com/p/EJEMPLO-${account}-${n}/`,
  daysAgo,
  caption,
  media: photos.map((p) => `sample:${p}`),
});

const ACCOUNTS: Record<string, { name: string; bio: string; website: string | null; posts: ReturnType<typeof post>[] }> = {
  'huellas.sol.ejemplo': {
    name: 'Huellas del Sol (ejemplo)',
    bio: 'Rescate de perritos en el Gran Santo Domingo 🐾 Cuenta de ejemplo: no existe.',
    website: 'https://huellas-sol.ejemplo.do',
    posts: [
      post('sol', 1, 3, '¡Luna busca hogar! 🐶💕 Tiene 2 años, es hembra, mediana, vacunada y desparasitada. Muy cariñosa con los niños y se lleva bien con otros perros. Está en Gazcue. Escríbenos al DM 📩 #adopta #adoptanocompres #republicadominicana', '/perros/morena.jpg', '/perros/canela.jpg'),
      post('sol', 2, 8, '🐾 CAMADA EN ADOPCIÓN 🐾 5 cachorritos de 3 meses, rescatados de un patio en Los Mina. Desparasitados, la primera vacuna puesta. Se entregan con compromiso de esterilizar. Info por mensaje directo 🙏 #cachorros #adopcion', '/perros/chispa.jpg'),
      post('sol', 3, 15, '¡PINTO FUE ADOPTADO! 🏡❤️ Gracias a todos los que compartieron. Ahora duerme en una cama con almohada. ADOPTADO ✅', '/perros/pinto.jpg'),
      post('sol', 4, 20, 'Ayúdanos con la cirugía de Brisa 🙏 Necesitamos RD$18,000 para operarla. Cuenta de ahorros Banco de Ejemplo 000-123456-7 a nombre de Huellas del Sol. ¡Cada peso cuenta! #ayuda', '/perros/brisa.jpg'),
      post('sol', 5, 1, '', '/perros/afiche-merengue.jpg'), // no caption: it's all written on the picture
    ],
  },
  'patas.nube.ejemplo': {
    name: 'Patas de Nube (ejemplo)',
    bio: 'Gatos y perros sin hogar en Santiago 🐱🐕 Cuenta de ejemplo: no existe.',
    website: null,
    posts: [
      post('nube', 1, 2, 'Conozcan a Tamarindo 😻 gato macho de 1 año, tranquilo, esterilizado y con sus vacunas al día. Le encanta el sol de la tarde. Se lleva bien con perros. Llama o escribe al 809-555-0148 🐈 #adoptaungato #gatosdeRD', '/gatos/tamarindo.jpg'),
      post('nube', 2, 5, '🚨 PERDIDA 🚨 Chispa, perrita pequeña blanca con manchas marrones, collar azul, se perdió ayer en Los Jardines. Si la ves, escríbenos por favor 🙏 #perdida #seBusca', '/perros/chispa.jpg'),
      post('nube', 4, 7, 'Café busca hogar 🐈‍⬛☕ Gata de 3 años, pequeña y tranquila. Esterilizada y vacunada. Se lleva bien con otros gatos, pero no con perros. Escríbenos por mensaje directo 💌 #gatosdeRD #adopta', '/gatos/cafe.jpg'),
      post('nube', 3, 12, '📅 Jornada de esterilización GRATIS este sábado 9:00 a.m. en la plaza del barrio. Trae a tu perro o gato en ayunas. Cupos limitados ✂️🐾 #esterilizacion', '/perros/cacao.jpg'),
      post('nube', 5, 1, '❤️🐾', '/gatos/afiche-sazon.jpg'),
    ],
  },
  'gatos.faro.ejemplo': {
    name: 'Gatos del Faro (ejemplo)',
    bio: 'Colonia felina del malecón de ejemplo 🐈 Cuenta de ejemplo: no existe.',
    website: null,
    posts: [
      post('faro', 1, 4, 'Dominó y Batata, hermanitos de 4 meses 🐱🐱 Dominó es macho, grisecito y juguetón; Batata es hembra, naranja y dormilona. Desparasitados. Los queremos juntos o separados, lo que importa es un hogar con amor 💛 #gatitos #adopta', '/gatos/domino.jpg', '/gatos/batata.jpg'),
      post('faro', 2, 6, 'Vendemos cachorros pura raza, 8 semanas, RD$15,000 negociable. Whatsapp 829-555-0190 🐕 #cachorros', '/perros/toston.jpg'),
      post('faro', 3, 1, 'Nuevo amigo en casa 🐕', '/perros/miel.jpg'),
    ],
  },
  'casa.palma.ejemplo': {
    name: 'Casa de la Palma (ejemplo)',
    bio: 'Hogar de paso para perros mayores, en San Cristóbal. Escríbenos al 809-555-0147. Cuenta de ejemplo: no existe.',
    website: null,
    posts: [
      post('palma', 1, 10, 'Cacao tiene 8 años y busca un hogar tranquilo donde terminar sus días mimado 🐕💛 Macho, grande, esterilizado y vacunado. Camina despacio y adora la compañía. #adopcionsenior', '/perros/cacao.jpg'),
      post('palma', 2, 2, 'Miel está RESERVADA 💕 La familia viene a conocerla el sábado. Perrita de 5 años, mediana, vacunada y esterilizada. Si algo cambia les avisamos.', '/perros/miel.jpg'),
    ],
  },
};

export const SAMPLE_HANDLES = Object.keys(ACCOUNTS);

export const readSample: ReadFeed = async (_env, handle, o = {}) => {
  const a = ACCOUNTS[handle];
  if (!a) throw new FeedError('not_found');
  const bio = handle === 'huellas.sol.ejemplo' && o.claimCode ? `${a.bio} ${o.claimCode}` : a.bio;
  const posts = a.posts.map(({ daysAgo, ...p }): FeedPost => ({ ...p, postedAt: isoIn(-daysAgo * 86_400_000) }));
  return { account: { handle, name: a.name, bio, website: a.website }, posts: o.after || o.claimCode ? [] : posts, next: null };
};
