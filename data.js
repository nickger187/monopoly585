// Spieldaten: 40 Felder, Gruppen, Ereigniskarten
// Mechanik (Preise, Mieten, Kartenwirkungen) entspricht dem klassischen Regelwerk,
// Namen, Texte und Gestaltung sind eigenständig.

export const START_MONEY = 1500;
export const GO_SALARY = 200;
export const JAIL_FINE = 50;
export const JAIL_INDEX = 10;
export const BANK_HOUSES = 32;
export const BANK_HOTELS = 12;

export const GROUPS = {
  brown:     { name: 'Stadtrand',      color: '#8B5A2B', house: 50 },
  lightblue: { name: 'Ausfallstraßen', color: '#7EC8E3', house: 50 },
  pink:      { name: 'Oberstadt', color: '#D9468F', house: 100 },
  orange:    { name: 'Bahnhofsviertel',  color: '#F28C28', house: 100 },
  red:       { name: 'Knapp',  color: '#D7263D', house: 150 },
  yellow:    { name: 'Ortsteile', color: '#F4D03F', house: 150 },
  green:     { name: 'Wahrzeichen',    color: '#1E9E5A', house: 200 },
  darkblue:  { name: 'Innenstadt', color: '#2B4C9B', house: 200 },
};

const street = (name, group, price, rent) => ({ type: 'street', name, group, price, rent, mortgage: price / 2 });
const station = (name) => ({ type: 'station', name, price: 200, mortgage: 100 });
const utility = (name, icon) => ({ type: 'utility', name, icon, price: 150, mortgage: 75 });

export const FIELDS = [
  { type: 'go', name: 'START' },
  street('Lösenbacher Straße', 'brown', 60, [2, 10, 30, 90, 160, 250]),
  { type: 'chest', name: 'Stadtkasse' },
  street('Heedfelder Straße', 'brown', 60, [4, 20, 60, 180, 320, 450]),
  { type: 'tax', name: 'Einkommensteuer', amount: 200 },
  station('Bahnhof Brügge'),
  street('Werdohler Straße', 'lightblue', 100, [6, 30, 90, 270, 400, 550]),
  { type: 'chance', name: 'Glück' },
  street('Altenaer Straße', 'lightblue', 100, [6, 30, 90, 270, 400, 550]),
  street('Kölner Straße', 'lightblue', 120, [8, 40, 100, 300, 450, 600]),
  { type: 'jail', name: 'Gefängnis' },
  street('Sauerfelder Straße', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  utility('Stadtwerke', '⚡'),
  street('Parkstraße', 'pink', 140, [10, 50, 150, 450, 625, 750]),
  street('Hochstraße', 'pink', 160, [12, 60, 180, 500, 700, 900]),
  station('Bahnhof Lüdenscheid'),
  street('Bahnhofstraße', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  { type: 'chest', name: 'Stadtkasse' },
  street('Grabenstraße', 'orange', 180, [14, 70, 200, 550, 750, 950]),
  street('Corneliusstraße', 'orange', 200, [16, 80, 220, 600, 800, 1000]),
  { type: 'parking', name: 'Stadtpark' },
  street('Knapper Straße', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  { type: 'chance', name: 'Glück' },
  street('Schillerstraße', 'red', 220, [18, 90, 250, 700, 875, 1050]),
  street('Freiherr-vom-Stein-Straße', 'red', 240, [20, 100, 300, 750, 925, 1100]),
  station('ZOB Sternplatz'),
  street('Brüninghausen', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  street('Buckesfeld', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
  utility('Versetalsperre', '💧'),
  street('Wehberg', 'yellow', 280, [24, 120, 360, 850, 1025, 1200]),
  { type: 'gotojail', name: 'Ab ins Gefängnis!' },
  street('Kulturhaus', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  street('Phänomenta', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
  { type: 'chest', name: 'Stadtkasse' },
  street('Stern-Center', 'green', 320, [28, 150, 450, 1000, 1200, 1400]),
  station('Bahnhof Oberbrügge'),
  { type: 'chance', name: 'Glück' },
  street('Rathausplatz', 'darkblue', 350, [35, 175, 500, 1100, 1300, 1500]),
  { type: 'tax', name: 'Luxussteuer', amount: 100 },
  street('Wilhelmstraße', 'darkblue', 400, [50, 200, 600, 1400, 1700, 2000]),
];

FIELDS.forEach((f, i) => { f.index = i; });

export const BUYABLE = (f) => f.type === 'street' || f.type === 'station' || f.type === 'utility';

export function groupMembers(group) {
  return FIELDS.filter((f) => f.group === group).map((f) => f.index);
}

// Kartenwirkungen:
// money(+/-), goto(index, passGo), back(n), jail, jailfree, repairs(house, hotel),
// payEach(n), collectEach(n), nearestStation, nearestUtility
export const CHANCE_CARDS = [
  { text: 'Rücke vor bis auf START. Ziehe 200 € ein.', a: { type: 'goto', to: 0 } },
  { text: 'Rücke vor bis zur Freiherr-vom-Stein-Straße. Kommst du über START, ziehe 200 € ein.', a: { type: 'goto', to: 24 } },
  { text: 'Rücke vor bis zur Sauerfelder Straße. Kommst du über START, ziehe 200 € ein.', a: { type: 'goto', to: 11 } },
  { text: 'Rücke vor bis zum nächsten Versorgungswerk. Gehört es jemandem, würfle und zahle das Zehnfache der Augenzahl.', a: { type: 'nearestUtility' } },
  { text: 'Rücke vor bis zum nächsten Bahnhof. Gehört er jemandem, zahle die doppelte Miete.', a: { type: 'nearestStation' } },
  { text: 'Rücke vor bis zum nächsten Bahnhof. Gehört er jemandem, zahle die doppelte Miete.', a: { type: 'nearestStation' } },
  { text: 'Deine Aktien werfen eine Dividende ab. Ziehe 50 € ein.', a: { type: 'money', amount: 50 } },
  { text: 'Freikarte: Du kommst aus dem Gefängnis frei. Behalte diese Karte, bis du sie brauchst.', a: { type: 'jailfree' } },
  { text: 'Gehe 3 Felder zurück.', a: { type: 'back', n: 3 } },
  { text: 'Gehe direkt ins Gefängnis. Gehe nicht über START. Ziehe keine 200 € ein.', a: { type: 'jail' } },
  { text: 'Renovierung fällig: Zahle 25 € pro Haus und 100 € pro Hotel.', a: { type: 'repairs', house: 25, hotel: 100 } },
  { text: 'Geblitzt auf der Altenaer Straße! Zahle 15 € Bußgeld.', a: { type: 'money', amount: -15 } },
  { text: 'Fahre zum Bahnhof Brügge. Kommst du über START, ziehe 200 € ein.', a: { type: 'goto', to: 5 } },
  { text: 'Bummel auf der Wilhelmstraße! Rücke vor bis zur Wilhelmstraße.', a: { type: 'goto', to: 39 } },
  { text: 'Du wurdest zum Vorsitzenden gewählt. Zahle jedem Mitspieler 50 €.', a: { type: 'payEach', amount: 50 } },
  { text: 'Dein Bausparvertrag ist fällig. Ziehe 150 € ein.', a: { type: 'money', amount: 150 } },
];

export const CHEST_CARDS = [
  { text: 'Rücke vor bis auf START. Ziehe 200 € ein.', a: { type: 'goto', to: 0 } },
  { text: 'Die Bank hat sich zu deinen Gunsten verrechnet. Ziehe 200 € ein.', a: { type: 'money', amount: 200 } },
  { text: 'Arztrechnung. Zahle 50 €.', a: { type: 'money', amount: -50 } },
  { text: 'Du verkaufst Wertpapiere. Ziehe 50 € ein.', a: { type: 'money', amount: 50 } },
  { text: 'Freikarte: Du kommst aus dem Gefängnis frei. Behalte diese Karte, bis du sie brauchst.', a: { type: 'jailfree' } },
  { text: 'Gehe direkt ins Gefängnis. Gehe nicht über START. Ziehe keine 200 € ein.', a: { type: 'jail' } },
  { text: 'Dein Urlaubsfonds wird ausgezahlt. Ziehe 100 € ein.', a: { type: 'money', amount: 100 } },
  { text: 'Steuerrückerstattung. Ziehe 20 € ein.', a: { type: 'money', amount: 20 } },
  { text: 'Du hast Geburtstag! Jeder Mitspieler schenkt dir 10 €.', a: { type: 'collectEach', amount: 10 } },
  { text: 'Deine Lebensversicherung wird fällig. Ziehe 100 € ein.', a: { type: 'money', amount: 100 } },
  { text: 'Krankenhausgebühren. Zahle 100 €.', a: { type: 'money', amount: -100 } },
  { text: 'Schulgeld. Zahle 50 €.', a: { type: 'money', amount: -50 } },
  { text: 'Beraterhonorar. Ziehe 25 € ein.', a: { type: 'money', amount: 25 } },
  { text: 'Straßenausbaubeitrag: Zahle 40 € pro Haus und 115 € pro Hotel.', a: { type: 'repairs', house: 40, hotel: 115 } },
  { text: 'Zweiter Platz beim Lüdenscheider Stadtfest-Wettbewerb. Ziehe 10 € ein.', a: { type: 'money', amount: 10 } },
  { text: 'Du erbst 100 €.', a: { type: 'money', amount: 100 } },
];

export const PLAYER_COLORS = ['#e63946', '#3a86ff', '#2a9d8f', '#ffbe0b', '#8338ec', '#fb8500'];
export const PLAYER_TOKENS = ['Krone', 'Würfel', 'Kristall', 'Ring', 'Turm', 'Stern'];
