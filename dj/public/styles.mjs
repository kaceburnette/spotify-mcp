export const styles = [
  {
    name: 'Club Heat',
    tag: 'Tech house',
    match: /james hype|tech house|bass house|club|hype|party/i,
    genres: ['Tech House', 'Bass House'],
    curve: [73, 81, 93, 98, 77],
    seeds: ['James Hype', 'Matroda', 'AC Slater', 'Chris Lake'],
  },
  {
    name: 'Lucid Dreams',
    tag: 'Melodic bass',
    match: /illenium|aluminum|melodic bass|dubstep|future bass|festival/i,
    genres: ['Melodic Bass', 'Future Bass'],
    curve: [52, 80, 96, 79, 43],
    seeds: ['ILLENIUM', 'Said The Sky', 'Dabin', 'Seven Lions'],
  },
  {
    name: 'Golden Hour',
    tag: 'Afro house',
    match: /afro|ibiza|sunset|beach|golden|summer/i,
    genres: ['Afro House', 'Deep House'],
    curve: [45, 52, 65, 71, 50],
    seeds: ['Black Coffee', 'Keinemusik', 'HUGEL', '&ME'],
  },
  {
    name: 'Underground',
    tag: 'Peak techno',
    match: /techno|warehouse|underground|rave/i,
    genres: ['Techno', 'Tech House'],
    curve: [76, 92, 97, 98, 85],
    seeds: ['Amelie Lens', 'Charlotte de Witte', 'Adam Beyer', 'Alignment'],
  },
  {
    name: 'Night Drive',
    tag: 'Melodic house',
    match: /drive|night|melodic house|progressive|road/i,
    genres: ['Melodic House', 'Deep House'],
    curve: [47, 65, 77, 69, 42],
    seeds: ['Lane 8', 'Ben Böhmer', 'Yotto', 'Marsh'],
  },
  {
    name: 'Coastline',
    tag: 'Deep house',
    match: /deep|chill|wind down|lounge|calm|smooth|relax/i,
    genres: ['Chill House', 'Deep House'],
    curve: [40, 52, 45, 36, 22],
    seeds: ['Nora En Pure', 'Kaskade', 'Sultan + Shepard', 'Le Youth'],
  },
  {
    name: 'Full Voltage',
    tag: 'Bass house',
    match: /electro|bounce|energy|gym/i,
    genres: ['Bass House', 'Tech House'],
    curve: [76, 90, 91, 99, 95],
    seeds: ['JOYRYDE', 'Habstrakt', 'Knock2', 'Dr. Fresch'],
  },
  {
    name: 'Afterglow',
    tag: 'Future bass',
    match: /dream|emotional|bass/i,
    genres: ['Future Bass', 'Melodic Bass'],
    curve: [44, 78, 89, 50, 35],
    seeds: ['Gryffin', 'San Holo', 'Nurko', 'William Black'],
  },
];
export function styleFor(text) {
  return styles.find(
    (s) =>
      s.match.test(text) ||
      text.toLowerCase().includes(s.name.toLowerCase()) ||
      s.seeds.some((a) => text.toLowerCase().includes(a.toLowerCase())),
  );
}
