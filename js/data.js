import { config } from './config.js';

// Fictional sample data. Every name, company, phone number and amount here is invented.
// Phone numbers use the 555-01xx range reserved for fiction; e-mails use example.com.
// A fixed random seed makes "Reset demo" restore exactly the same data set; dates are
// placed relative to the day the demo is (re)seeded so the data always looks current.

const FIRST = ['Marcus', 'Elena', 'Derek', 'Priya', 'Tomas', 'Grace', 'Luis', 'Hannah', 'Andre', 'Nadia',
  'Caleb', 'Rosa', 'Victor', 'Imani', 'Owen', 'Sofia', 'Jamal', 'Clara', 'Ruben', 'Leah'];
const LAST = ['Reed', 'Vargas', 'Holloway', 'Nair', 'Brandt', 'Okafor', 'Delgado', 'Pruitt', 'Castillo', 'Lindqvist',
  'Monroe', 'Ferreira', 'Whitaker', 'Banerjee', 'Calloway', 'Ibarra', 'Sutton', 'Navarro', 'Kowalski', 'Ashford'];

const BROKERS = [
  ['Northline Freight Partners', 'Chicago', 'IL', 30], ['BlueRiver Logistics', 'Memphis', 'TN', 21],
  ['Summit Cargo Brokers', 'Denver', 'CO', 30], ['Pinecrest Transport Services', 'Atlanta', 'GA', 45],
  ['Lonestar Load Exchange', 'Dallas', 'TX', 15], ['Harbor Point Logistics', 'Houston', 'TX', 30],
  ['Redwood Freight Group', 'Phoenix', 'AZ', 30], ['Crossroads Brokerage', 'Oklahoma City', 'OK', 21],
  ['Meridian Supply Chain', 'Nashville', 'TN', 30], ['Ironbridge Logistics', 'St. Louis', 'MO', 45],
  ['Prairie Wind Freight', 'Kansas City', 'MO', 30], ['Coastal Gate Logistics', 'New Orleans', 'LA', 21],
];
const SHIPPERS = [
  ['Trinity Building Supply', 'Fort Worth', 'TX', 30], ['Gulf Coast Produce Co.', 'Houston', 'TX', 15],
  ['Red River Paper Mills', 'Shreveport', 'LA', 30],
];

// [city, state, miles from Dallas]
const PLACES = [
  ['Houston', 'TX', 240], ['Austin', 'TX', 195], ['San Antonio', 'TX', 275], ['El Paso', 'TX', 635],
  ['Laredo', 'TX', 430], ['Oklahoma City', 'OK', 205], ['Tulsa', 'OK', 255], ['Little Rock', 'AR', 320],
  ['Memphis', 'TN', 450], ['Nashville', 'TN', 665], ['Atlanta', 'GA', 780], ['Birmingham', 'AL', 645],
  ['New Orleans', 'LA', 505], ['Shreveport', 'LA', 190], ['Kansas City', 'MO', 505], ['St. Louis', 'MO', 630],
  ['Denver', 'CO', 795], ['Albuquerque', 'NM', 645], ['Phoenix', 'AZ', 1065], ['Chicago', 'IL', 925],
];
const ORIGINS = [['Dallas', 'TX'], ['Fort Worth', 'TX'], ['Houston', 'TX'], ['Dallas', 'TX'], ['Arlington', 'TX']];
const FACILITIES = ['Distribution Center', 'Cold Storage', 'Warehouse #2', 'Cross-Dock', 'Plant', 'Retail DC', 'Terminal'];
const COMMODITIES = ['Packaged foods', 'Building materials', 'Paper products', 'Beverages', 'Auto parts',
  'Retail goods', 'Produce', 'Frozen foods', 'Household goods', 'Steel coils'];
const TRUCK_MODELS = [['Freightliner', 'Cascadia'], ['Kenworth', 'T680'], ['Peterbilt', '579'], ['Volvo', 'VNL 760'], ['International', 'LT625']];
const VENDORS_FUEL = ['Pilot', 'Love\'s', 'TA Petro', 'Flying J', 'Buc-ee\'s Fleet'];
const FUEL_STATES = ['TX', 'TX', 'TX', 'OK', 'AR', 'LA', 'TN', 'NM', 'MO', 'GA'];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isoDate(d) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

export function createSeed(seed) {
  const r = rng(seed);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const int = (min, max) => Math.floor(r() * (max - min + 1)) + min;
  const round = (n, step = 1) => Math.round(n / step) * step;
  const today = isoDate(new Date());
  const ts = (iso, hh = 9) => `${iso}T${String(hh).padStart(2, '0')}:${String(int(0, 59)).padStart(2, '0')}:00`;

  const company = {
    // Name from config.js; address, phone and e-mail are placeholders for the demo, not real details.
    name: config.companyName, dba: '', phone: '(214) 555-0100', email: 'dispatch@example.com',
    address: '100 Example Parkway, Suite 100', city: 'Dallas', state: 'TX', zip: '75201',
    invoiceTerms: 30, invoicePrefix: 'INV-', loadPrefix: 'NT-', remitTo: 'Remit to factoring company on file (demo)',
  };

  const users = [
    { id: 'U1', name: 'Demo Owner', email: 'owner@example.com', role: 'Owner', active: true, lastSeen: today },
    { id: 'U2', name: 'Elena Vargas', email: 'dispatch1@example.com', role: 'Dispatcher', active: true, lastSeen: today },
    { id: 'U3', name: 'Victor Sutton', email: 'billing@example.com', role: 'Billing', active: true, lastSeen: addDays(today, -1) },
    { id: 'U4', name: 'Grace Monroe', email: 'safety@example.com', role: 'Safety', active: true, lastSeen: addDays(today, -3) },
  ];

  const brokers = [...BROKERS.map((b, i) => ({ b, type: 'Broker', i })), ...SHIPPERS.map((b, i) => ({ b, type: 'Shipper', i: i + 12 }))]
    .map(({ b: [name, city, state, terms], type, i }) => {
      const score = int(58, 97);
      return {
        id: `B${i + 1}`, name, type, city, state, terms,
        contact: `${pick(FIRST)} ${pick(LAST)}`,
        phone: `(${pick(['312', '901', '303', '404', '214', '713', '602', '405'])}) 555-01${String(10 + i).padStart(2, '0')}`,
        email: `loads@${name.toLowerCase().replace(/[^a-z]+/g, '')}.example.com`,
        creditScore: score, avgDaysToPay: Math.max(9, Math.round(terms * (1.35 - score / 200) + int(-4, 6))),
        status: score < 62 ? 'Watch' : 'Approved', notes: '',
      };
    });

  const trucks = Array.from({ length: 15 }, (_, i) => {
    const [make, model] = pick(TRUCK_MODELS);
    return {
      id: `T${i + 1}`, unit: String(101 + i), make, model, year: int(2018, 2025),
      status: i === 6 ? 'In shop' : i === 13 ? 'Out of service' : 'Active',
      odometer: int(180, 640) * 1000 + int(0, 999), mpg: +(6.1 + r() * 1.5).toFixed(1),
      lastServiceMiles: 0, serviceIntervalMiles: 25000,
    };
  });
  trucks.forEach((t) => { t.lastServiceMiles = t.odometer - int(2000, 27000); });

  const trailerTypes = ['Dry van', 'Dry van', 'Dry van', 'Reefer', 'Reefer', 'Flatbed'];
  const trailers = Array.from({ length: 12 }, (_, i) => ({
    id: `R${i + 1}`, unit: `T-${201 + i}`, type: trailerTypes[i % trailerTypes.length], length: 53,
    year: int(2016, 2024), status: i === 9 ? 'In shop' : 'Active',
  }));

  const names = new Set();
  const drivers = Array.from({ length: 18 }, (_, i) => {
    let name;
    do { name = `${pick(FIRST)} ${pick(LAST)}`; } while (names.has(name));
    names.add(name);
    const owner = i % 6 === 5;
    const perMile = !owner && i % 3 === 1;
    return {
      id: `D${i + 1}`, name, type: owner ? 'Owner-operator' : 'Company driver',
      payType: perMile ? 'mile' : 'percent', payRate: owner ? 0.88 : perMile ? +(0.58 + int(0, 8) / 100).toFixed(2) : +(0.26 + int(0, 4) / 100).toFixed(2),
      phone: `(214) 555-01${String(20 + i).padStart(2, '0')}`, email: `driver${i + 1}@example.com`,
      homeBase: pick(['Dallas, TX', 'Fort Worth, TX', 'Garland, TX', 'Mesquite, TX', 'Irving, TX', 'Houston, TX']),
      hireDate: addDays(today, -int(60, 2400)), status: i === 16 ? 'On leave' : i === 17 ? 'Inactive' : 'Active',
      truckId: i < 15 ? `T${i + 1}` : null, rating: +(4 + r()).toFixed(1),
      recurringDeductions: owner ? [{ type: 'Occupational insurance', amount: 45 }, { type: 'Trailer rental', amount: 150 }] : [],
    };
  });
  // Drivers 16–18 have no assigned truck; trucks 7 (in shop) and 14 (out of service) keep their driver idle.

  // ---- Loads: 60 across all statuses, spread over the last ~11 weeks plus the coming week.
  const plan = [
    ...Array(30).fill('Paid'), ...Array(8).fill('Invoiced'), ...Array(6).fill('Delivered'),
    ...Array(4).fill('In transit'), ...Array(3).fill('Dispatched'), ...Array(2).fill('Assigned'),
    ...Array(5).fill('Booked'), ...Array(2).fill('Cancelled'),
  ];
  const activeDrivers = drivers.filter((d) => d.status === 'Active' && d.truckId && !['T7', 'T14'].includes(d.truckId));
  const loads = [];
  const invoices = [];
  const documents = [];
  let docSeq = 1;
  let invSeq = 1041;
  const addDoc = (loadId, type, uploadedAt, status) => {
    documents.push({
      id: `DOC${docSeq++}`, loadId, type, status, uploadedAt, uploadedBy: type === 'RC' ? 'Elena Vargas' : 'Driver app (simulated)',
      fileName: `${type.toLowerCase()}-${loadId.toLowerCase()}.pdf`, sizeKb: int(80, 900), note: '',
    });
  };

  let activeIdx = 0;
  plan.forEach((status, i) => {
    const id = `L${i + 1}`;
    const number = `NT-${24310 + i}`;
    const [oCity, oState] = pick(ORIGINS);
    let [dCity, dState, miles] = pick(PLACES);
    if (dCity === oCity) { [dCity, dState, miles] = PLACES[(PLACES.findIndex((p) => p[0] === dCity) + 3) % PLACES.length]; }
    miles = Math.max(120, miles + int(-25, 40) + (oCity === 'Houston' ? 60 : 0));
    const ratePerMile = 2.05 + r() * 1.15 + (miles < 300 ? 0.6 : 0);
    const rate = round(miles * ratePerMile, 25);
    const broker = r() < 0.85 ? brokers[int(0, 11)] : brokers[int(12, 14)];

    // Pickup date by status: done loads in the past, future loads ahead.
    let offset;
    if (status === 'Paid') offset = -int(24, 78);
    else if (status === 'Invoiced') offset = -int(6, 22);
    else if (status === 'Delivered') offset = -int(2, 5);
    else if (status === 'In transit') offset = -int(0, 2);
    else if (status === 'Dispatched') offset = int(0, 1);
    else if (status === 'Assigned') offset = int(1, 3);
    else if (status === 'Booked') offset = int(1, 6);
    else offset = -int(5, 30);
    const pickupDate = addDays(today, offset);
    const transitDays = Math.max(1, Math.ceil(miles / 520));
    const deliveryDate = addDays(pickupDate, transitDays);

    let driverId = null; let truckId = null; let trailerId = null;
    if (!['Booked', 'Cancelled'].includes(status)) {
      const isCurrent = ['In transit', 'Dispatched', 'Assigned'].includes(status);
      const d = isCurrent ? activeDrivers[activeIdx++ % activeDrivers.length] : pick(activeDrivers);
      driverId = d.id; truckId = d.truckId; trailerId = trailers[int(0, 8)].id;
    }

    const accessorials = [];
    if (['Paid', 'Invoiced', 'Delivered'].includes(status) && r() < 0.22) accessorials.push({ type: pick(['Detention', 'Lumper', 'Layover']), amount: pick([75, 100, 150, 200, 250]) });

    const history = [];
    const created = addDays(pickupDate, -int(1, 4));
    history.push({ at: ts(created, 8), status: 'Booked', by: 'Elena Vargas', note: `Rate confirmation from ${broker.name}` });
    const order = ['Assigned', 'Dispatched', 'In transit', 'Delivered', 'Invoiced', 'Paid'];
    const reach = status === 'Cancelled' ? -1 : order.indexOf(status);
    if (reach >= 0) history.push({ at: ts(created, 10), status: 'Assigned', by: 'Elena Vargas', note: 'Driver and truck assigned' });
    if (reach >= 1) history.push({ at: ts(addDays(pickupDate, -1), 16), status: 'Dispatched', by: 'Elena Vargas', note: 'Load details sent to driver' });
    if (reach >= 2) history.push({ at: ts(pickupDate, 8), status: 'In transit', by: 'Driver app (simulated)', note: 'Pickup confirmed, BOL uploaded' });
    if (reach >= 3) history.push({ at: ts(deliveryDate, 14), status: 'Delivered', by: 'Driver app (simulated)', note: 'Delivery confirmed' });
    if (reach >= 4) history.push({ at: ts(addDays(deliveryDate, 1), 11), status: 'Invoiced', by: 'Victor Sutton', note: 'Invoice sent to broker (simulated)' });
    if (status === 'Cancelled') history.push({ at: ts(addDays(created, 1), 12), status: 'Cancelled', by: 'Elena Vargas', note: 'Broker cancelled before pickup' });

    const load = {
      id, number, brokerId: broker.id, brokerRef: `${broker.name.split(' ')[0].slice(0, 3).toUpperCase()}-${int(100000, 999999)}`,
      status, equipment: pick(['Dry van', 'Dry van', 'Reefer', 'Flatbed']), commodity: pick(COMMODITIES),
      weight: round(int(18000, 44000), 100),
      pickup: { facility: `${pick(['North', 'East', 'Central', 'Lakeside', 'Metro'])} ${pick(FACILITIES)}`, city: oCity, state: oState, date: pickupDate, time: pick(['06:00', '07:30', '08:00', '09:00', '10:00', '13:00']) },
      delivery: { facility: `${dCity} ${pick(FACILITIES)}`, city: dCity, state: dState, date: deliveryDate, time: pick(['07:00', '08:00', '10:00', '12:00', '14:00', '16:00']) },
      miles, deadhead: int(0, 85), rate, accessorials, driverId, truckId, trailerId,
      createdAt: ts(created, 8), history, invoiceId: null, notes: '',
    };
    loads.push(load);

    if (status !== 'Cancelled') addDoc(id, 'RC', ts(created, 8), 'Approved');
    if (reach >= 2) addDoc(id, 'BOL', ts(pickupDate, 9), 'Approved');
    if (reach >= 3) {
      const podStatus = status === 'Delivered' && i % 2 === 0 ? 'Pending review' : 'Approved';
      if (!(status === 'Delivered' && i === plan.lastIndexOf('Delivered'))) addDoc(id, 'POD', ts(deliveryDate, 15), podStatus);
    }

    if (reach >= 4) {
      const issued = addDays(deliveryDate, 1);
      const amount = rate + accessorials.reduce((s, a) => s + a.amount, 0);
      const inv = {
        id: `I${invSeq}`, number: `INV-${invSeq}`, loadId: id, brokerId: broker.id, issued,
        due: addDays(issued, broker.terms), amount, payments: [], status: 'Open',
        factoring: { status: 'Not submitted', submittedAt: null, fundedAt: null, advancePct: 0.9, feePct: 0.025, advance: 0, fee: 0, reserve: 0, disputeReason: '' },
      };
      invSeq++;
      const factored = r() < 0.7;
      if (factored) {
        const f = inv.factoring;
        f.submittedAt = issued; f.fee = round(amount * f.feePct, 0.01); f.advance = round(amount * f.advancePct, 0.01);
        f.reserve = round(amount - f.advance - f.fee, 0.01);
        if (status === 'Paid') { f.status = 'Closed'; f.fundedAt = addDays(issued, 1); }
        else { f.status = i % 5 === 0 ? 'Disputed' : i % 3 === 0 ? 'Submitted' : 'Funded'; if (f.status !== 'Submitted') f.fundedAt = addDays(issued, 1); }
        if (f.status === 'Disputed') f.disputeReason = 'Broker reports POD signature missing';
      }
      if (status === 'Paid') {
        const payDate = addDays(issued, Math.min(broker.avgDaysToPay, 60));
        const method = factored ? 'Factoring' : pick(['ACH', 'ACH', 'Check']);
        inv.payments.push({ id: `P${invSeq}`, date: payDate, amount, method, reference: `${method === 'Check' ? 'CHK' : 'TRX'}-${int(10000, 99999)}` });
        inv.status = 'Paid';
        history.push({ at: ts(payDate, 13), status: 'Paid', by: 'Victor Sutton', note: `Payment recorded (${method})` });
      }
      invoices.push(inv);
      load.invoiceId = inv.id;
    }
  });

  // ---- Expenses: fuel (with gallons and state for IFTA) and other operating costs, last 90 days.
  const expenses = [];
  let exSeq = 1;
  for (let day = -90; day <= 0; day++) {
    const iso = addDays(today, day);
    // Fuel volume is scaled to the ~60 sample loads (about one fill-up every other day fleet-wide),
    // so MPG and IFTA figures come out realistic.
    const fills = r() < 0.35 ? 1 : 0;
    for (let k = 0; k < fills; k++) {
      const t = trucks[int(0, 14)];
      if (t.status !== 'Active') continue;
      const gallons = +(90 + r() * 70).toFixed(1);
      const ppg = +(3.45 + r() * 0.6).toFixed(3);
      const drv = drivers.find((d) => d.truckId === t.id);
      expenses.push({ id: `E${exSeq++}`, date: iso, category: 'Fuel', truckId: t.id, driverId: drv ? drv.id : null, vendor: pick(VENDORS_FUEL), state: pick(FUEL_STATES), gallons, pricePerGallon: ppg, amount: +(gallons * ppg).toFixed(2), note: '' });
    }
    if (r() < 0.2) expenses.push({ id: `E${exSeq++}`, date: iso, category: 'Tolls', truckId: trucks[int(0, 14)].id, driverId: null, vendor: pick(['NTTA', 'Harris County Toll', 'OTA PikePass']), amount: +(12 + r() * 45).toFixed(2), note: '' });
    if (r() < 0.06) expenses.push({ id: `E${exSeq++}`, date: iso, category: 'Repairs', truckId: trucks[int(0, 14)].id, driverId: null, vendor: pick(['Metro Truck Service', 'Lone Star Diesel', 'Roadside Tire Co.']), amount: round(220 + r() * 1100, 0.01), note: pick(['Tire replacement', 'Brake adjustment', 'Air line repair', 'DEF sensor']) });
    // Fixed costs are sized to the sample's load volume (a slice of a real fleet's month), so the
    // demo shows a plausible operating margin.
    if (iso.endsWith('-01')) {
      expenses.push({ id: `E${exSeq++}`, date: iso, category: 'Insurance', truckId: null, driverId: null, vendor: 'Fleet insurance premium (demo)', amount: 1900, note: 'Monthly premium' });
      expenses.push({ id: `E${exSeq++}`, date: iso, category: 'Office', truckId: null, driverId: null, vendor: 'Office lease (demo)', amount: 600, note: '' });
    }
    if (iso.endsWith('-15')) expenses.push({ id: `E${exSeq++}`, date: iso, category: 'Truck payments', truckId: null, driverId: null, vendor: 'Equipment finance (demo)', amount: 2600, note: 'Monthly truck notes' });
  }

  // ---- Maintenance records
  const maintenance = [];
  trucks.forEach((t, i) => {
    maintenance.push({ id: `M${i * 2 + 1}`, unitType: 'Truck', unitId: t.id, date: addDays(today, -int(10, 80)), type: 'Preventive maintenance (PM-A)', odometer: t.lastServiceMiles, cost: round(380 + r() * 300, 0.01), vendor: pick(['Metro Truck Service', 'Lone Star Diesel']), notes: 'Oil, filters, grease, inspection' });
    if (r() < 0.5) maintenance.push({ id: `M${i * 2 + 2}`, unitType: 'Truck', unitId: t.id, date: addDays(today, -int(20, 120)), type: pick(['Tires (steer)', 'Brake job', 'DPF cleaning', 'Coolant service']), odometer: t.lastServiceMiles - int(5000, 30000), cost: round(600 + r() * 2400, 0.01), vendor: pick(['Roadside Tire Co.', 'Lone Star Diesel']), notes: '' });
  });
  maintenance.push({ id: 'M90', unitType: 'Truck', unitId: 'T7', date: addDays(today, -2), type: 'Turbo replacement (in progress)', odometer: trucks[6].odometer, cost: 0, vendor: 'Lone Star Diesel', notes: 'Expected back in service in 3 days' });

  // ---- Compliance items (documents with expiry dates)
  const compliance = [];
  let cSeq = 1;
  const addC = (entityType, entityId, docType, expires) => compliance.push({ id: `C${cSeq++}`, entityType, entityId, docType, expires, fileOnRecord: true });
  drivers.forEach((d, i) => {
    addC('Driver', d.id, 'CDL', addDays(today, i === 3 ? -4 : i === 8 ? 21 : int(120, 1300)));
    addC('Driver', d.id, 'Medical card', addDays(today, i === 5 ? 12 : i === 11 ? -9 : i === 14 ? 27 : int(60, 700)));
    addC('Driver', d.id, 'Annual MVR review', addDays(today, i === 2 ? 6 : int(40, 360)));
    addC('Driver', d.id, 'Drug & alcohol clearinghouse query', addDays(today, i === 9 ? -15 : int(30, 360)));
  });
  trucks.forEach((t, i) => {
    addC('Truck', t.id, 'Registration', addDays(today, i === 4 ? 9 : i === 10 ? -3 : int(40, 360)));
    addC('Truck', t.id, 'Annual DOT inspection', addDays(today, i === 1 ? 18 : int(30, 360)));
    addC('Truck', t.id, 'Insurance card', addDays(today, int(150, 200)));
  });
  trailers.forEach((t, i) => {
    addC('Trailer', t.id, 'Registration', addDays(today, i === 2 ? 25 : int(60, 360)));
    addC('Trailer', t.id, 'Annual DOT inspection', addDays(today, i === 7 ? -6 : int(30, 360)));
  });
  addC('Company', 'CO', 'Auto liability insurance', addDays(today, 162));
  addC('Company', 'CO', 'Cargo insurance', addDays(today, 162));
  addC('Company', 'CO', 'UCR registration', addDays(today, 14));
  addC('Company', 'CO', 'IRP cab cards', addDays(today, 74));
  compliance[compliance.length - 5].fileOnRecord = false; // one missing file

  const accidents = [
    { id: 'A1', date: addDays(today, -41), driverId: 'D4', truckId: 'T4', location: 'I-30 near Texarkana, TX', severity: 'Minor', description: 'Mirror clipped while parked at a truck stop. No injuries.', status: 'Closed' },
    { id: 'A2', date: addDays(today, -9), driverId: 'D9', truckId: 'T9', location: 'Shipper yard, Houston, TX', severity: 'Minor', description: 'Trailer contacted a dock bumper while backing. Photos taken.', status: 'Under review' },
  ];

  const messages = [];
  let mSeq = 1;
  const addM = (driverId, from, text, at) => messages.push({ id: `MSG${mSeq++}`, driverId, from, text, at, read: from === 'dispatch' });
  addM('D2', 'driver', 'Loaded and rolling, BOL uploaded.', ts(addDays(today, 0), 7));
  addM('D2', 'dispatch', 'Thanks. Receiver opens at 7, check in at the guard shack.', ts(addDays(today, 0), 7));
  addM('D5', 'driver', 'Running about 40 minutes behind because of construction on I-20.', ts(addDays(today, 0), 9));
  addM('D1', 'driver', 'Can I get an advance for fuel today?', ts(addDays(today, -1), 15));
  addM('D1', 'dispatch', 'Approved $200, it will show on your next settlement.', ts(addDays(today, -1), 16));
  addM('D11', 'driver', 'Medical card renewal appointment is next Tuesday.', ts(addDays(today, -2), 11));

  const advances = [
    { id: 'ADV1', driverId: 'D1', date: addDays(today, -1), amount: 200, note: 'Fuel advance', recovered: false },
    { id: 'ADV2', driverId: 'D8', date: addDays(today, -6), amount: 150, note: 'Cash advance', recovered: false },
  ];

  const settlements = [];

  const activity = [
    { at: ts(today, 7), text: 'Pickup confirmed by driver app (simulated)', kind: 'load' },
    { at: ts(addDays(today, -1), 16), text: 'Fuel advance approved', kind: 'payroll' },
  ];

  return {
    meta: { version: 1, seededAt: today, seed },
    company, users, brokers, trucks, trailers, drivers, loads, invoices, documents, expenses,
    maintenance, compliance, accidents, messages, advances, settlements, activity,
    counters: { load: 24310 + plan.length, invoice: invSeq, doc: docSeq, expense: exSeq, message: mSeq, settlement: 1, accident: 3, maintenance: 91, payment: 9000, advance: 3, compliance: cSeq, broker: 16, truck: 16, trailer: 13, driver: 19 },
  };
}
