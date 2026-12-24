-- Migration number: 0030 	 2026-12-24
-- Shelters and rescues of the Dominican Republic, found by hand on the web (docs/shelters.md has the sources, and the
-- ones left out). Each gets a page nobody has claimed yet, with its Instagram account linked and not read. Only public
-- facts about the organisation: no people, phones, logos or photos.
-- OR IGNORE: a shelter that already registered here keeps its own record, and only gains its account.
INSERT OR IGNORE INTO shelters (id, slug, name, description, place_id, website, status) VALUES
  ('adoptame-rd', 'adoptame-rd', 'Adóptame RD', 'Rescata perros y les busca hogar desde 2014, con casas que los acogen mientras tanto.', 'el-bonito-santo-domingo', 'https://www.adoptamerd.com/', 'unclaimed'),
  ('fundacion-albergue-s-o-s', 'fundacion-albergue-s-o-s', 'Fundación Albergue S.O.S.', 'Rescata perros y gatos y los cuida en su albergue de Pedro Brand hasta que encuentran hogar.', 'pedro-brand-santo-domingo', 'https://alberguesos.com/', 'unclaimed'),
  ('fundacion-animales-en-vilo', 'fundacion-animales-en-vilo', 'Fundación Animales en Vilo', 'Acoge y cura perros y gatos desamparados para darlos en adopción. Existe desde 2016.', 'los-alcarrizos-santo-domingo', NULL, 'unclaimed'),
  ('diakimyi-sociedad-protectora-de-animales', 'diakimyi-sociedad-protectora-de-animales', 'Diakimyi, Sociedad Protectora de Animales', 'Rescata perros, gatos y caballos en San Cristóbal, y enseña a cuidarlos.', 'san-cristobal-san-cristobal', NULL, 'unclaimed'),
  ('fundacion-de-blanck', 'fundacion-de-blanck', 'Fundación De Blanck', 'Rescata perros maltratados o abandonados, y da charlas sobre el respeto a los animales.', 'la-cuaba-santo-domingo', 'https://fundaciondeblanck.org/', 'unclaimed'),
  ('fundacion-peluditos-con-futuro-fundapef', 'fundacion-peluditos-con-futuro-fundapef', 'Fundación Peluditos con Futuro (FUNDAPEF)', 'Rescata, cuida y da en adopción perros abandonados o maltratados.', 'santo-domingo-de-guzman-distrito-nacional', 'https://fundapef.org/', 'unclaimed'),
  ('patronato-amigos-de-los-animales-padela', 'patronato-amigos-de-los-animales-padela', 'Patronato Amigos de los Animales (PADELA)', 'Protege a los animales callejeros, maltratados o abandonados desde 1983.', 'ciudad-colonial-distrito-nacional', 'https://padela.org/', 'unclaimed'),
  ('pet-home-rd', 'pet-home-rd', 'Pet Home RD', 'Rescata perros y gatos y los da en adopción vacunados, desparasitados y esterilizados.', 'santo-domingo-de-guzman-distrito-nacional', NULL, 'unclaimed'),
  ('safe-and-happy-pet-foundation', 'safe-and-happy-pet-foundation', 'Safe and Happy Pet Foundation', 'Rescata perros y gatos y los da en adopción desde 2014.', 'engombe-santo-domingo', 'https://safeandhappypets.wixsite.com/safe-and-happy-pet', 'unclaimed'),
  ('fundacion-animales-en-peligro', 'fundacion-animales-en-peligro', 'Fundación Animales en Peligro', 'Acoge perros y gatos abandonados en su refugio de Canabacoa y los da en adopción.', 'canabacoa-santiago', 'https://animalesenpeligro.org.do/', 'unclaimed'),
  ('fundacion-ecoportal-dominicana', 'fundacion-ecoportal-dominicana', 'Fundación Ecoportal Dominicana', 'Refugio de perros y gatos rescatados, con visitas guiadas y charlas para escuelas.', 'la-victoria-santo-domingo', 'https://www.fundacionecoportaldominicana.org/', 'unclaimed'),
  ('ghetto2garden', 'ghetto2garden', 'Ghetto2Garden', 'Santuario de animales rescatados del maltrato: perros, gatos, caballos y animales de granja.', 'pedro-brand-santo-domingo', 'https://ghetto2garden.com/', 'unclaimed'),
  ('cat-lovers-rd', 'cat-lovers-rd', 'Cat Lovers RD', 'Promueve la adopción de gatos, los esteriliza a bajo costo y apoya a quienes los rescatan.', 'santo-domingo-de-guzman-distrito-nacional', NULL, 'unclaimed'),
  ('dogs-and-cats-of-the-dominican-republic-dcdr', 'dogs-and-cats-of-the-dominican-republic-dcdr', 'Dogs and Cats of the Dominican Republic (DCDR)', 'Esteriliza, cura y da en adopción perros y gatos en Punta Cana y Luperón.', 'punta-cana-la-altagracia', 'https://www.dcdr.org/', 'unclaimed'),
  ('collares-rojos', 'collares-rojos', 'Collares Rojos', 'Esteriliza perros y gatos en Bayahíbe, y busca hogar a los que rescata.', 'bayahibe-la-altagracia', NULL, 'unclaimed'),
  ('reto-rescate', 'reto-rescate', 'Reto Rescate', 'Rescata perros y gatos abandonados en Santiago y los da en adopción.', 'santiago-de-los-caballeros-santiago', 'https://retorescate.org/', 'unclaimed'),
  ('rescued-by-love-rd', 'rescued-by-love-rd', 'Rescued By Love RD', 'Rescata y rehabilita animales callejeros hasta encontrarles un hogar.', 'santo-domingo-de-guzman-distrito-nacional', 'https://rescuedbylove.club/', 'unclaimed'),
  ('proteccion-animal-cabrera', 'proteccion-animal-cabrera', 'Protección Animal Cabrera', 'Ayuda a los animales callejeros de Cabrera y sus alrededores, y promueve su adopción.', 'cabrera-maria-trinidad-sanchez', NULL, 'unclaimed'),
  ('puppy-palace-dr', 'puppy-palace-dr', 'Puppy Palace DR', 'Rescata y cura cachorros y perros abandonados en Sosúa.', 'sosua-puerto-plata', NULL, 'unclaimed'),
  ('rescate-nefertiti', 'rescate-nefertiti', 'Rescate Nefertiti', 'Rescata perros de la calle en Santo Domingo.', 'santo-domingo-de-guzman-distrito-nacional', NULL, 'unclaimed');

-- The note is for admins: where the account comes from, and what's still to be confirmed with the shelter.
INSERT OR IGNORE INTO shelter_feeds (shelter_id, handle, note)
WITH known (slug, handle, note) AS (VALUES
  ('adoptame-rd', 'adoptamerd', 'Estuvo en el Cometón 2026. Cuenta y zona: su web.'),
  ('fundacion-albergue-s-o-s', 'alberguesos', 'Estuvo en el Cometón 2026. Cuenta: su entrevista en Petepua. Zona: Hoy, 2026.'),
  ('fundacion-animales-en-vilo', 'vilofund', 'Estuvo en el Cometón 2026. Cuenta: directorio dd.com.do. Por confirmar: la cuenta y la zona.'),
  ('diakimyi-sociedad-protectora-de-animales', 'diakimyi', 'Estuvo en el Cometón 2026. Cuenta y zona: su entrevista en Petepua.'),
  ('fundacion-de-blanck', 'fundacion_de_blanck', 'Estuvo en el Cometón 2026. Cuenta: Hoy, 2025. Zona: Diario Libre.'),
  ('fundacion-peluditos-con-futuro-fundapef', 'fundapef', 'Estuvo en el Cometón 2026. Cuenta: su web. Por confirmar: el municipio, que no publican.'),
  ('patronato-amigos-de-los-animales-padela', 'padelaorg', 'Estuvo en el Cometón 2026. Cuenta y zona: su web.'),
  ('pet-home-rd', 'adopcionespethomerd', 'Estuvo en el Cometón 2026. Es su cuenta de adopciones (Diario Libre, 2023); también usan @pethomerd. Por confirmar: el municipio.'),
  ('safe-and-happy-pet-foundation', 'safeandhappypetdr', 'Estuvo en el Cometón 2026. Cuenta y zona: su web. Por confirmar: escriben «Engombe, Santo Domingo Este», y Engombe queda en Santo Domingo Oeste.'),
  ('fundacion-animales-en-peligro', 'animalesenpeligroinc', 'Cuenta: su web. Zona: Listín Diario, 2024.'),
  ('fundacion-ecoportal-dominicana', 'fundacionecoportaldominicana', 'Cuenta y zona: su web.'),
  ('ghetto2garden', 'ghetto2garden', 'Cuenta: su web. Zona: SPCA International.'),
  ('cat-lovers-rd', 'catloversrd', 'Cuenta: Diario Libre, 2023, y Petepua. No es un albergue: apoya a rescatistas. Por confirmar: el municipio.'),
  ('dogs-and-cats-of-the-dominican-republic-dcdr', 'dogsandcats_dominicanrepublic', 'Cuenta y zonas: su web.'),
  ('collares-rojos', 'collaresrojos', 'Cuenta y zona: Casa de Campo Living. Por confirmar: que siga activo; no encontramos nada con fecha reciente.'),
  ('reto-rescate', 'retorescate', 'Cuenta y zona: su web.'),
  ('rescued-by-love-rd', 'rescuedbyloverd', 'Cuenta: su web. Por confirmar: el municipio, que no publican.'),
  ('proteccion-animal-cabrera', 'proteccionanimalcabrera', 'Cuenta: su perfil. Zona: adopta.do.'),
  ('puppy-palace-dr', 'puppypalacedr', 'Cuenta: GoFundMe, 2024. Zona: su página de Facebook.'),
  ('rescate-nefertiti', 'rescatenefertiti', 'Cuenta: su perfil. Zona: adopta.do. Por confirmar: que siga recibiendo animales; en 2021 contó que cerró su albergue.')
)
SELECT s.id, known.handle, known.note FROM known JOIN shelters s ON s.slug = known.slug;
