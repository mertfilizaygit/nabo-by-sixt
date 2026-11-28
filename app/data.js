/* Nabo demo data: listings, Munich neighbourhoods, verified 2026/27 peak dates, sample SIXT offers. */
window.NABO_DATA = {
  today: '2026-11-28',
  // Real Munich map (OpenStreetMap data, Web Mercator). Positions are pixels on img/munich-map.webp.
  map: { img: 'img/munich-map.webp', w: 3000, h: 3559, S: 48.052, W: 11.43, N: 48.238, E: 11.665 },
  areas: {
    'Moosach': [1026, 1104], 'Schwabing': [2042, 1323], 'Bogenhausen': [2361, 1777], 'Neuhausen': [1296, 1604],
    'Maxvorstadt': [1690, 1664], 'Altstadt': [1846, 1918], 'Haidhausen': [2185, 2017], 'Au': [1988, 2160],
    'Giesing': [1950, 2431], 'Sendling': [1393, 2297], 'Pasing': [392, 1728]
  },
  landmarks: [['Englischer Garten', 2081, 1513], ['Theresienwiese', 1524, 2037], ['Olympiapark', 1532, 1235], ['Nymphenburg', 936, 1526], ['Isar', 1700, 2560]],
  sixtBranch: { name: 'SIXT München Hauptbahnhof', pos: [1660, 1873] },
  segments: [
    { id: 'all', label: 'All cars' },
    { id: 'everyday', label: 'Everyday' },
    { id: 'electric', label: 'Electric' },
    { id: 'family', label: 'Family & SUV' },
    { id: 'group', label: '9 seats' },
    { id: 'camper', label: 'Campers' },
    { id: 'utility', label: 'Pickups & vans' },
    { id: 'classic', label: 'Classics' }
  ],
  listings: [
    { id: 'c1', title: 'Small SUV', seg: 'everyday', img: 'img/car-c1-suv.jpg', pos: [2010, 1360], color: 'Red, black roof', year: 2019, seats: 5, fuel: 'Petrol', gear: 'Automatic', area: 'Schwabing', walk: 4, price: 32, host: 'Anna', pickup: ['keyless'], delivery: true, handsOff: true,
      blurb: 'Small SUV with a high seat, Apple CarPlay and a big boot for an IKEA run. Parked outside a café in Schwabing, keyless pickup.', feats: ['CarPlay', 'Parking sensors', 'Child seat on request'], booked: [['2026-12-11', '2026-12-13'], ['2027-09-18', '2027-10-03']] },
    { id: 'c2', title: 'Electric hatchback', seg: 'electric', img: 'img/car-c2.jpg', pos: [1722, 1638], color: 'White', year: 2022, seats: 5, fuel: 'Electric · 300 km', gear: 'Automatic', area: 'Maxvorstadt', walk: 6, price: 38, host: 'Tobias', pickup: ['keyless'], delivery: false, handsOff: true,
      blurb: 'Quiet, quick and always charged at pickup. It lives at the street charger, Type 2 cable in the boot.', feats: ['Charging card', 'Heat pump', 'Adaptive cruise'], booked: [['2026-12-11', '2026-12-13']] },
    { id: 'c3', title: 'Family estate', seg: 'family', img: 'img/car-c3.jpg', pos: [2148, 2052], color: 'Dark green', year: 2016, seats: 5, fuel: 'Diesel', gear: 'Automatic', area: 'Haidhausen', walk: 8, price: 44, host: 'Markus', pickup: ['keyless', 'meet'], delivery: true, handsOff: true,
      blurb: 'Room for two kids, a pram and a weekend in the mountains. The roof box stays on all winter.', feats: ['Roof box', 'Isofix x2', 'Winter tyres'], booked: [] },
    { id: 'c4', title: '9-seat minibus', seg: 'group', img: 'img/car-c4.jpg', pos: [1422, 2268], color: 'Silver', year: 2014, seats: 9, fuel: 'Diesel', gear: 'Manual', area: 'Sendling', walk: 11, price: 79, host: 'Sophie', pickup: ['meet'], delivery: false, handsOff: true,
      blurb: 'The football-team bus. Nine seats, sliding door, a normal licence (B) is enough.', feats: ['9 seats', 'Tow bar', 'Licence B'], booked: [['2026-12-11', '2026-12-13'], ['2027-09-18', '2027-10-03']] },
    { id: 'c5', title: 'Pop-top camper van', seg: 'camper', img: 'img/car-c5.jpg', pos: [1790, 2445], color: 'Sage green', year: 2021, seats: 4, fuel: 'Diesel', gear: 'Automatic', area: 'Giesing', walk: 9, price: 95, host: 'Jonas', pickup: ['meet'], delivery: false, handsOff: true,
      blurb: 'Sleeps two up, two down. Fridge, stove and a fold-out awning. Lake Starnberg is 40 minutes away.', feats: ['Sleeps 4', 'Kitchen', 'Awning'], booked: [] },
    { id: 'c6', title: 'Double-cab pickup', seg: 'utility', img: 'img/car-c6.jpg', pos: [432, 1762], color: 'Dark red', year: 2013, seats: 5, fuel: 'Diesel', gear: 'Manual', area: 'Pasing', walk: 5, price: 59, host: 'Leonie', pickup: ['keyless', 'meet'], delivery: true, handsOff: false,
      blurb: 'Open load bed for the sofa you found on Kleinanzeigen, or the Christmas tree. Straps and blankets in the cab.', feats: ['Load bed 1.5 m', 'Straps', '4x4'], booked: [] },
    { id: 'c7', title: '1970s classic roadster', seg: 'classic', img: 'img/car-c7.jpg', pos: [2328, 1738], color: 'Cream', year: 1972, seats: 2, fuel: 'Petrol', gear: 'Manual', area: 'Bogenhausen', walk: 7, price: 119, host: 'Felix', pickup: ['meet'], delivery: true, handsOff: false,
      blurb: 'H-plate classic for weddings and sunny drives along the Isar. Felix gives a five-minute intro.', feats: ['Convertible', 'H-plate', 'Wedding ribbons'], booked: [] },
    { id: 'c8', title: 'City car', seg: 'everyday', img: 'img/car-c8.jpg', pos: [1958, 2192], color: 'Mustard yellow', year: 2015, seats: 4, fuel: 'Petrol', gear: 'Manual', area: 'Au', walk: 3, price: 25, host: 'Emma', pickup: ['keyless'], delivery: false, handsOff: true,
      blurb: 'Fits any parking spot in the Au. Perfect for a Saturday errand loop or a run to the Christkindlmarkt.', feats: ['Bluetooth', 'Tiny turning circle'], booked: [['2026-12-11', '2026-12-13'], ['2027-09-18', '2027-10-03']] },
    { id: 'c9', title: 'Mid-size SUV', seg: 'family', img: 'img/car-c9.jpg', pos: [1332, 1630], color: 'Black', year: 2021, seats: 5, fuel: 'Hybrid', gear: 'Automatic', area: 'Neuhausen', walk: 6, price: 54, host: 'Moritz', pickup: ['keyless'], delivery: true, handsOff: true,
      blurb: 'All-wheel drive and winter tyres for Garmisch weekends. Ski rack fits four pairs.', feats: ['AWD', 'Ski rack', 'Heated seats'], booked: [['2026-12-11', '2026-12-13']] },
    { id: 'c10', title: 'High-roof cargo van', seg: 'utility', img: 'img/car-c10.jpg', pos: [1062, 1132], color: 'White', year: 2018, seats: 3, fuel: 'Diesel', gear: 'Manual', area: 'Moosach', walk: 10, price: 55, host: 'Hannah', pickup: ['meet'], delivery: true, handsOff: true,
      blurb: 'Moves a one-bedroom flat in two trips. Trolley and moving blankets included.', feats: ['11 m³', 'Trolley', 'Blankets'], booked: [['2026-12-11', '2026-12-13']] }
  ],
  // The busiest weekend of the Christmas-market season: Krampuslauf at the Christkindlmarkt on Sunday 13 Dec 2026 (muenchen.de)
  busyWeekend: { from: '2026-12-12', to: '2026-12-13', name: 'Christmas market weekend', note: 'Krampuslauf at the Christkindlmarkt on Sunday' },
  // Verified dates: muenchen.de (Christkindlmarkt 20 Nov–24 Dec 2026, Tollwood 24 Nov–23 Dec 2026, Wiesn), Messe München / IAA / BAU, Bavarian school holidays (km.bayern.de)
  events: [
    { id: 'xmarkets', name: 'Christmas markets & Tollwood', start: '2026-11-20', end: '2026-12-23', mult: 1.25, util: 0.8, boost: { utility: 1.15, everyday: 1.1 }, why: 'Christkindlmarkt and Tollwood bring visitors, and everyone needs a car for the tree and the gifts. Weekends book out first.' },
    { id: 'xmas', name: 'Christmas holidays', start: '2026-12-24', end: '2027-01-08', mult: 1.25, util: 0.85, boost: { family: 1.15 }, why: 'Families leave Munich and visitors arrive for the holidays.' },
    { id: 'bau', name: 'BAU 2027 trade fair', start: '2027-01-11', end: '2027-01-15', mult: 1.3, util: 0.8, why: 'Trade-fair week at Messe München, hotels and rental cars run short.' },
    { id: 'fasching', name: 'Winter break', start: '2027-02-08', end: '2027-02-12', mult: 1.15, util: 0.75, boost: { family: 1.2 }, why: 'Ski week: SUVs and estates go to the Alps.' },
    { id: 'easter', name: 'Easter holidays', start: '2027-03-22', end: '2027-04-02', mult: 1.2, util: 0.8, boost: { camper: 1.3 }, why: 'First camper trips of the year.' },
    { id: 'pfingsten', name: 'Whitsun holidays', start: '2027-05-18', end: '2027-05-28', mult: 1.25, util: 0.85, boost: { camper: 1.4 }, why: 'Two weeks off school in Bavaria, campers are in demand.' },
    { id: 'tl', name: 'transport logistic + automatica', start: '2027-06-22', end: '2027-06-25', mult: 1.25, util: 0.8, why: 'Two trade fairs at Messe München in the same week.' },
    { id: 'summer', name: 'Summer holidays', start: '2027-08-02', end: '2027-09-13', mult: 1.2, util: 0.85, boost: { camper: 1.5, group: 1.2 }, why: 'Six weeks of holidays, the longest peak of the year.' },
    { id: 'iaa', name: 'IAA Mobility 2027', start: '2027-09-07', end: '2027-09-12', mult: 1.4, util: 0.9, why: 'The world mobility fair brings visitors to Messe München and the city centre.' },
    { id: 'wiesn', name: 'Oktoberfest (Wiesn)', start: '2027-09-18', end: '2027-10-03', mult: 1.6, util: 0.95, boost: { group: 1.3 }, why: 'Munich\'s biggest demand spike. Group vans and city cars go first.' }
  ],
  // Real SIXT categories as listed on sixt.de ("oder ähnlich"). Prices are indicative for a December weekend, not live quotes.
  sixtOffers: [
    { id: 's1', model: 'VW Polo', cls: 'Small car', seg: 'everyday', seats: 5, price: 49 },
    { id: 's2', model: 'VW Golf', cls: 'Compact', seg: 'everyday', seats: 5, price: 59 },
    { id: 's3', model: 'Cupra Tavascan', cls: 'Electric SUV', seg: 'electric', seats: 5, price: 79 },
    { id: 's4', model: 'BMW 3 Series Touring', cls: 'Large estate', seg: 'family', seats: 5, price: 85 },
    { id: 's5', model: 'VW Tiguan', cls: 'SUV', seg: 'family', seats: 5, price: 89 },
    { id: 's6', model: 'VW Caravelle', cls: '9-seat minibus', seg: 'group', seats: 9, price: 139 }
  ]
};
