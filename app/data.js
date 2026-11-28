/* Nabo demo data: listings, Munich neighbourhoods, verified 2026/27 peak dates, sample SIXT offers. */
window.NABO_DATA = {
  today: '2026-11-28',
  // relative map positions (1000 x 800 stylised Munich map)
  areas: {
    'Moosach': [255, 170], 'Schwabing': [520, 215], 'Bogenhausen': [720, 315], 'Neuhausen': [340, 330],
    'Maxvorstadt': [465, 350], 'Altstadt': [540, 440], 'Haidhausen': [665, 455], 'Au': [590, 545],
    'Giesing': [660, 640], 'Sendling': [395, 625], 'Pasing': [130, 465]
  },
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
    { id: 'c1', title: 'Compact hatchback', seg: 'everyday', img: 'img/car-hatch.jpg', color: 'Dark blue', year: 2019, seats: 5, fuel: 'Petrol', gear: 'Manual', area: 'Schwabing', walk: 4, price: 39, host: 'Anna', pickup: ['keyless'], delivery: true, handsOff: true,
      blurb: 'Easy city car with Apple CarPlay and a big boot for an IKEA run. Parked on a quiet street, keyless pickup.', feats: ['CarPlay', 'Parking sensors', 'Child seat on request'], wiesnBooked: true },
    { id: 'c2', title: 'Electric hatchback', seg: 'electric', img: 'img/car-ev.jpg', color: 'White', year: 2022, seats: 5, fuel: 'Electric · 300 km', gear: 'Automatic', area: 'Maxvorstadt', walk: 6, price: 45, host: 'Tobias', pickup: ['keyless'], delivery: false, handsOff: true,
      blurb: 'Quiet, quick and always charged at pickup. Type 2 cable in the boot, charging card included.', feats: ['Charging card', 'Heat pump', 'Adaptive cruise'], wiesnBooked: true },
    { id: 'c3', title: 'Family estate', seg: 'family', img: 'img/car-estate.jpg', color: 'Grey', year: 2020, seats: 5, fuel: 'Diesel', gear: 'Automatic', area: 'Haidhausen', walk: 8, price: 49, host: 'Mehmet', pickup: ['keyless', 'meet'], delivery: true, handsOff: true,
      blurb: 'Room for two kids, a pram and a weekend in the mountains. Roof box available in winter.', feats: ['Roof box', 'Isofix x2', 'Winter tyres'], wiesnBooked: false },
    { id: 'c4', title: '9-seat minibus', seg: 'group', img: 'img/car-minibus.jpg', color: 'Silver', year: 2018, seats: 9, fuel: 'Diesel', gear: 'Manual', area: 'Sendling', walk: 11, price: 89, host: 'Sophie', pickup: ['meet'], delivery: false, handsOff: true,
      blurb: 'The football-team bus. Nine seats, sliding doors, normal licence (B) is enough.', feats: ['9 seats', 'Tow bar', 'Licence B'], wiesnBooked: true },
    { id: 'c5', title: 'Pop-top camper van', seg: 'camper', img: 'img/car-camper.jpg', color: 'Sage green', year: 2021, seats: 4, fuel: 'Diesel', gear: 'Automatic', area: 'Giesing', walk: 9, price: 115, host: 'Jonas', pickup: ['meet'], delivery: false, handsOff: true,
      blurb: 'Sleeps two up, two down. Fridge, stove and a fold-out awning. Lake Starnberg is 40 minutes away.', feats: ['Sleeps 4', 'Kitchen', 'Awning'], wiesnBooked: false },
    { id: 'c6', title: 'Double-cab pickup', seg: 'utility', img: 'img/car-pickup.jpg', color: 'Dark red', year: 2019, seats: 5, fuel: 'Diesel', gear: 'Automatic', area: 'Pasing', walk: 5, price: 79, host: 'Leonie', pickup: ['keyless', 'meet'], delivery: true, handsOff: false,
      blurb: 'Open load bed for the sofa you found on Kleinanzeigen. Straps and blankets in the cab.', feats: ['Load bed 1.5 m', 'Straps', '4x4'], wiesnBooked: false },
    { id: 'c7', title: '1974 classic roadster', seg: 'classic', img: 'img/car-classic.jpg', color: 'Cream', year: 1974, seats: 2, fuel: 'Petrol', gear: 'Manual', area: 'Bogenhausen', walk: 7, price: 149, host: 'Felix', pickup: ['meet'], delivery: true, handsOff: false,
      blurb: 'H-plate classic for weddings and summer drives along the Isar. Host gives a five-minute intro.', feats: ['Convertible', 'H-plate', 'Wedding ribbons'], wiesnBooked: false },
    { id: 'c8', title: 'City car', seg: 'everyday', img: 'img/car-city.jpg', color: 'Mustard yellow', year: 2017, seats: 4, fuel: 'Petrol', gear: 'Manual', area: 'Au', walk: 3, price: 29, host: 'Elif', pickup: ['keyless'], delivery: false, handsOff: true,
      blurb: 'Fits any parking spot in the Au. Perfect for a Saturday errand loop.', feats: ['Bluetooth', 'Tiny turning circle'], wiesnBooked: true },
    { id: 'c9', title: 'Mid-size SUV', seg: 'family', img: 'img/car-suv.jpg', color: 'Black', year: 2021, seats: 5, fuel: 'Hybrid', gear: 'Automatic', area: 'Neuhausen', walk: 6, price: 69, host: 'Moritz', pickup: ['keyless'], delivery: true, handsOff: true,
      blurb: 'All-wheel drive and winter tyres for Garmisch weekends. Ski rack fits four pairs.', feats: ['AWD', 'Ski rack', 'Heated seats'], wiesnBooked: true },
    { id: 'c10', title: 'High-roof cargo van', seg: 'utility', img: 'img/car-cargo.jpg', color: 'White', year: 2019, seats: 3, fuel: 'Diesel', gear: 'Manual', area: 'Moosach', walk: 10, price: 65, host: 'Hannah', pickup: ['meet'], delivery: true, handsOff: true,
      blurb: 'Moves a one-bedroom flat in two trips. Trolley and moving blankets included.', feats: ['11 m³', 'Trolley', 'Blankets'], wiesnBooked: true }
  ],
  // Verified dates: muenchen.de (Wiesn), Messe München / IAA / BAU, Bavarian school holidays (km.bayern.de)
  events: [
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
  sixtOffers: [
    { id: 's1', title: 'Compact (VW Golf or similar)', branch: 'SIXT München Hauptbahnhof', price: 58, img: null },
    { id: 's2', title: 'Van 9 seats (Ford Tourneo or similar)', branch: 'SIXT München Ostbahnhof', price: 139, img: null },
    { id: 's3', title: 'SUV (BMW X1 or similar)', branch: 'SIXT München Hauptbahnhof', price: 92, img: null }
  ]
};
