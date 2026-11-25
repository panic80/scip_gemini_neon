// Realistic anonymized SharePoint fixtures matching the exact column schemas
// referenced in powerapps/G4xG8-Unit-Dashboard/Src/App.pa.yaml.

export function createDefaultFixtures(): Record<string, Record<string, unknown>[]> {
  const now = new Date('2026-11-22T09:30:00');
  const in14d = new Date('2026-12-06T00:00:00');
  const in120d = new Date('2027-03-22T00:00:00');
  const past5d = new Date('2026-11-17T00:00:00');

  return {
    'G4xG8 Settings': [
      { ID: 1, Key: 'TestMode', Value: 'true', SettingValue: 'true', Description: 'Starts everyone on scrTestIntro to try roles' },
      { ID: 2, Key: 'TrialEndsOn', Value: '30 Nov 2026', SettingValue: '30 Nov 2026', Description: 'Shown on scrTestIntro' },
      { ID: 3, Key: 'DemoMode', Value: 'true', SettingValue: 'true', Description: 'Routes notices to DemoEmail' },
      { ID: 4, Key: 'DemoEmail', Value: 'albert.kim@ecn.forces.gc.ca', SettingValue: 'albert.kim@ecn.forces.gc.ca', Description: 'Demo notice recipient' },
      { ID: 5, Key: 'DemoDOAUIC', Value: '3658', SettingValue: '3658', Description: 'Demo DOA picker UIC' },
      { ID: 6, Key: 'Ari', Value: 'on', SettingValue: 'on', Description: 'ARI receipts screen visibility' },
      { ID: 7, Key: 'Repository', Value: 'on', SettingValue: 'on', Description: 'Document repository visibility' },
      { ID: 8, Key: 'QuoteReader', Value: 'on', SettingValue: 'on', Description: 'PDF quote reader intake' },
      { ID: 9, Key: 'Welcome', Value: 'on', SettingValue: 'on', Description: 'Welcome calendar landing screen visibility' },
    ],

    'G4xG8 Units': [
      { ID: 1, 'Unit Key': '32CBGHQ', UnitCode: '3658', ShortName: '32 CBG HQ', NameEN: '32 Canadian Brigade Group HQ', NameFR: 'QG du 32e Groupe-brigade du Canada', Funds: '3658JC 3658XX', Active: true, SortOrder: 1 },
      { ID: 2, 'Unit Key': 'GGHG', UnitCode: '3171', ShortName: 'GGHG', NameEN: 'Governor General’s Horse Guards', NameFR: 'Governor General’s Horse Guards', Funds: '3171XX', Active: true, SortOrder: 2 },
      { ID: 3, 'Unit Key': 'QOR', UnitCode: '3172', ShortName: 'QOR of C', NameEN: 'The Queen’s Own Rifles of Canada', NameFR: 'The Queen’s Own Rifles of Canada', Funds: '3172XX', Active: true, SortOrder: 3 },
      { ID: 4, 'Unit Key': '48TH', UnitCode: '3173', ShortName: '48th Highrs', NameEN: '48th Highlanders of Canada', NameFR: '48th Highlanders of Canada', Funds: '3173XX', Active: true, SortOrder: 4 },
      { ID: 5, 'Unit Key': '32SVCBN', UnitCode: '3180', ShortName: '32 Svc Bn', NameEN: '32 Service Battalion', NameFR: '32e Bataillon des services', Funds: '3180XX', Active: true, SortOrder: 5 },
    ],

    'G4xG8 People': [
      { ID: 1, Title: 'WO Albert Kim', Email: 'albert.kim@ecn.forces.gc.ca', Position: 'G8 Fin Ops', IsTest: false },
      { ID: 2, Title: 'Maj Sarah Chen', Email: 'sarah.chen@ecn.forces.gc.ca', Position: 'DCO 32 CBG', IsTest: false },
      { ID: 3, Title: 'Capt Marc Tremblay', Email: 'marc.tremblay@ecn.forces.gc.ca', Position: 'Adjt QOR of C', IsTest: false },
      { ID: 4, Title: 'Sgt Priya Patel', Email: 'priya.patel@ecn.forces.gc.ca', Position: 'RQ Clerk GGHG', IsTest: true },
    ],

    'G4xG8 Role Assignments': [
      { ID: 1, PersonEmail: 'albert.kim@ecn.forces.gc.ca', PersonName: 'WO Albert Kim', Role: 'G8 Admin', UnitKey: '', Active: true, EndsOn: null, IsTest: false },
      { ID: 2, PersonEmail: 'albert.kim@ecn.forces.gc.ca', PersonName: 'WO Albert Kim', Role: 'FMC', UnitKey: '', Active: true, EndsOn: null, IsTest: false },
      { ID: 3, PersonEmail: 'sarah.chen@ecn.forces.gc.ca', PersonName: 'Maj Sarah Chen', Role: 'DOA holder', UnitKey: '32CBGHQ', Active: true, DOAListItemId: 101, EndsOn: in120d, IsTest: false },
      { ID: 4, PersonEmail: 'marc.tremblay@ecn.forces.gc.ca', PersonName: 'Capt Marc Tremblay', Role: 'Unit Admin', UnitKey: 'QOR', Active: true, EndsOn: in14d, IsTest: true },
      { ID: 5, PersonEmail: 'priya.patel@ecn.forces.gc.ca', PersonName: 'Sgt Priya Patel', Role: 'Unit personnel', UnitKey: 'GGHG', Active: true, EndsOn: null, IsTest: true },
    ],

    'G4xG8 FMC Assignments': [
      { ID: 1, Title: '32CBGHQ', Active: true, 'FMC Name': 'WO Albert Kim', 'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'Backup FMC Name': 'Maj Sarah Chen', 'Backup FMC Email': 'sarah.chen@ecn.forces.gc.ca' },
      { ID: 2, Title: 'GGHG', Active: true, 'FMC Name': 'WO Albert Kim', 'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'Backup FMC Name': '', 'Backup FMC Email': '' },
      { ID: 3, Title: 'QOR', Active: true, 'FMC Name': 'WO Albert Kim', 'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'Backup FMC Name': '', 'Backup FMC Email': '' },
      { ID: 4, Title: '48TH', Active: true, 'FMC Name': 'WO Albert Kim', 'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'Backup FMC Name': '', 'Backup FMC Email': '' },
      { ID: 5, Title: '32SVCBN', Active: true, 'FMC Name': 'WO Albert Kim', 'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'Backup FMC Name': '', 'Backup FMC Email': '' },
    ],

    'G4xG8 IOList': [
      {
        ID: 1, 'Fiscal Year': 2026, 'Unit Key': '32CBGHQ', 'IO Number': 'C00365801', Description: 'HQ Collective Training & Exercises',
        Budget: 245000, Actuals: 112450.25, Commitment: 38200, 'Fund Reservation': 14500, Available: 79849.75,
        'O&M Budget': 145000, 'O&M Actuals': 64250.25, 'O&M Committed': 32700, 'O&M Available': 48049.75,
        'Pay Budget': 100000, 'Pay Actuals': 48200, 'Pay Committed': 20000, 'Pay Available': 31800,
        Snapshot: now, 'Source File': 'DRMIS_32CBG_2026-11-21.xlsx', 'In Latest Report': true,
      },
      {
        ID: 2, 'Fiscal Year': 2026, 'Unit Key': '32CBGHQ', 'IO Number': 'C00365804', Description: 'IT Equipment & Comms Sustainment',
        Budget: 42000, Actuals: 39850, Commitment: 5400, 'Fund Reservation': 1200, Available: -4450,
        'O&M Budget': 42000, 'O&M Actuals': 39850, 'O&M Committed': 6600, 'O&M Available': -4450,
        'Pay Budget': 0, 'Pay Actuals': 0, 'Pay Committed': 0, 'Pay Available': 0,
        Snapshot: now, 'Source File': 'DRMIS_32CBG_2026-11-21.xlsx', 'In Latest Report': true,
      },
      {
        ID: 3, 'Fiscal Year': 2026, 'Unit Key': 'GGHG', 'IO Number': 'C00317102', Description: 'Armoured Recce Field Exercise',
        Budget: 168000, Actuals: 74200, Commitment: 21500, 'Fund Reservation': 8500, Available: 63800,
        'O&M Budget': 98000, 'O&M Actuals': 41200, 'O&M Committed': 18000, 'O&M Available': 38800,
        'Pay Budget': 70000, 'Pay Actuals': 33000, 'Pay Committed': 12000, 'Pay Available': 25000,
        Snapshot: now, 'Source File': 'DRMIS_32CBG_2026-11-21.xlsx', 'In Latest Report': true,
      },
      {
        ID: 4, 'Fiscal Year': 2026, 'Unit Key': 'QOR', 'IO Number': 'C00317201', Description: 'Infantry Basic & Parachute Support',
        Budget: 192500, Actuals: 98400.5, Commitment: 31000, 'Fund Reservation': 6200, Available: 56899.5,
        'O&M Budget': 112500, 'O&M Actuals': 58400.5, 'O&M Committed': 22200, 'O&M Available': 31899.5,
        'Pay Budget': 80000, 'Pay Actuals': 40000, 'Pay Committed': 15000, 'Pay Available': 25000,
        Snapshot: now, 'Source File': 'DRMIS_32CBG_2026-11-21.xlsx', 'In Latest Report': true,
      },
      {
        ID: 5, 'Fiscal Year': 2026, 'Unit Key': '32SVCBN', 'IO Number': 'C00318009', Description: 'Fleet Maintenance & POL',
        Budget: 115000, Actuals: 99200, Commitment: 18400, 'Fund Reservation': 0, Available: -2600,
        'O&M Budget': 115000, 'O&M Actuals': 99200, 'O&M Committed': 18400, 'O&M Available': -2600,
        'Pay Budget': 0, 'Pay Actuals': 0, 'Pay Committed': 0, 'Pay Available': 0,
        Snapshot: now, 'Source File': 'DRMIS_32CBG_2026-11-21.xlsx', 'In Latest Report': true,
      },
    ],

    'G4xG8 Fin Code Requests': [
      {
        ID: 1001, 'Request ID': 'FCR-2026-0142', 'Unit Key': '32CBGHQ', 'IO Number': 'C00365801', Fund: '3658JC',
        Status: 'Submitted', 'Estimated Cost': 3450, Quantity: 1,
        Who: 'WO Albert Kim, G8 Ops', What: 'Portable thermal printers & field toner kits', Where: 'Meaford Training Area', Why: 'Ex STALWART GUARDIAN command post printing',
        'Requested By Email': 'albert.kim@ecn.forces.gc.ca', 'Requested By Name': 'WO Albert Kim',
        'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'Backup FMC Email': 'sarah.chen@ecn.forces.gc.ca',
        'DOA Holder': '', 'DOA Holder Email': '', 'Fin Code': '', Created: now, IsTest: true,
      },
      {
        ID: 1002, 'Request ID': 'FCR-2026-0141', 'Unit Key': 'GGHG', 'IO Number': 'C00317102', Fund: '3171XX',
        Status: 'Issued', 'Estimated Cost': 1280, Quantity: 4,
        Who: 'Sgt Priya Patel, RQ', What: 'Field battery packs for tactical radios', Where: 'Denison Armoury', Why: 'Weekend recce exercise',
        'Requested By Email': 'albert.kim@ecn.forces.gc.ca', 'Requested By Name': 'WO Albert Kim',
        'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'Backup FMC Email': '',
        'Fin Code': 'Cost Center: 3171AA | Fund Center: 3171 | Fund: 3171XX | IO: C00317102 | Commitment: 510 | Line #: 001',
        Created: past5d, IsTest: true,
      },
      {
        ID: 1003, 'Request ID': 'FCR-2026-0139', 'Unit Key': '32CBGHQ', 'IO Number': 'C00365801', Fund: '3658JC',
        Status: 'With DOA', 'Estimated Cost': 6800, Quantity: 2,
        Who: 'Capt Marc Tremblay', What: 'Rental generators for brigade CP', Where: 'CFB Borden', Why: 'Brigade FTX power backup',
        'Requested By Email': 'albert.kim@ecn.forces.gc.ca', 'Requested By Name': 'WO Albert Kim',
        'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'DOA Holder': 'Maj Sarah Chen', 'DOA Holder Email': 'albert.kim@ecn.forces.gc.ca',
        'Fin Code': 'Cost Center: 3658JC | Fund Center: 3658 | Fund: 3658JC | IO: C00365801 | Commitment: 510 | Line #: 002',
        Created: past5d, IsTest: true,
      },
      {
        ID: 1004, 'Request ID': 'FCR-2026-0135', 'Unit Key': 'QOR', 'IO Number': 'C00317201', Fund: '3172XX',
        Status: 'DOA approved', 'Estimated Cost': 890, Quantity: 1,
        Who: 'Capt Marc Tremblay', What: 'Range target frames & lumber', Where: 'Winona Rifle Range', Why: 'IBTS range qualification',
        'Requested By Email': 'albert.kim@ecn.forces.gc.ca', 'Requested By Name': 'WO Albert Kim',
        'FMC Email': 'albert.kim@ecn.forces.gc.ca', 'DOA Holder': 'Maj Sarah Chen', 'DOA Holder Email': 'sarah.chen@ecn.forces.gc.ca',
        'Fin Code': 'Cost Center: 3172AA | Fund Center: 3172 | Fund: 3172XX | IO: C00317201 | Commitment: 510 | Line #: 001',
        Created: past5d, IsTest: true,
      },
    ],

    'G4xG8 Request History': [
      { ID: 1, Title: 'FCR-2026-0142', RequestItemId: 1001, FromStatus: '', ToStatus: 'Submitted', ActionTaken: 'Submitted', ActorName: 'WO Albert Kim', ActorEmail: 'albert.kim@ecn.forces.gc.ca', ActionAt: now, Comment: '' },
    ],

    'G4xG8 ARI Bills': [
      { ID: 9001, Title: 'ARI GGHG 2026-10', Unit: 'GGHG', UnitKey: 'GGHG', InvoiceNo: 'ARI-3171-2026-10', BillMonth: '2026-10', Status: 'Locked', InvoiceTotal: 418.37, Created: new Date('2026-10-31T15:00:00') },
    ],

    'G4xG8 Request Documents': [],

    'G4xG8 Access Requests': [
      { ID: 1, Title: 'Cpl Jordan Lee', PersonEmail: 'jordan.lee@ecn.forces.gc.ca', PersonName: 'Cpl Jordan Lee', UnitKey: 'QOR', Position: 'Orderly Room Clerk', Note: 'Need to submit FIN code requests', Status: 'Open', Created: now, IsTest: true },
    ],

    '32 CBG DOA List': [
      {
        ID: 101, 'SN / PRI': 'A12 345 678', 'Incumbent Name': 'Sarah Chen', 'First Name': 'Sarah', Surname: 'Chen', Rank: 'Maj',
        'Incumbent Position Title': 'Deputy Commanding Officer', Unit: '32 CBG HQ', 'Unit(s)': '3658JC', 'Cost Centre': '3658JC',
        'Current Status': 20, 'Expiry Date': in120d,
        '1 (Control of Commitments - Sec 32 of FA': 0,
        '13 (Expenditure Initiation - Goods & Ser': 25000,
        '14 (Procurement Initiation - Goods & Ser': 25000,
        '25 (Certification Authority - Sec 34 of': 0,
      },
      {
        ID: 102, 'SN / PRI': 'B98 765 432', 'Incumbent Name': 'David Okafor', 'First Name': 'David', Surname: 'Okafor', Rank: 'LCol',
        'Incumbent Position Title': 'Commanding Officer', Unit: 'GGHG', 'Unit(s)': '3171XX', 'Cost Centre': '3171AA',
        'Current Status': 20, 'Expiry Date': in14d,
        '1 (Control of Commitments - Sec 32 of FA': 0,
        '13 (Expenditure Initiation - Goods & Ser': 100000,
        '14 (Procurement Initiation - Goods & Ser': 50000,
        '25 (Certification Authority - Sec 34 of': 0,
      },
      {
        ID: 103, 'SN / PRI': 'C44 112 233', 'Incumbent Name': 'Marc Tremblay', 'First Name': 'Marc', Surname: 'Tremblay', Rank: 'Capt',
        'Incumbent Position Title': 'Adjutant', Unit: 'QOR of C', 'Unit(s)': '3172XX', 'Cost Centre': '3172AA',
        'Current Status': 30, 'Expiry Date': in120d,
        '1 (Control of Commitments - Sec 32 of FA': 10000,
        '13 (Expenditure Initiation - Goods & Ser': 10000,
        '14 (Procurement Initiation - Goods & Ser': 5000,
        '25 (Certification Authority - Sec 34 of': 10000,
      },
    ],

    'G4xG8 IO Commitments': [
      { ID: 1, DocNumber: '4500192831', DocItem: '00010', DocType: 'PO', CommitmentItem: '510', LineText: 'Field rations & catering support', GLAccount: '52110', CostCentre: '3658JC', PostingDate: past5d, DueDate: in14d, PostedBy: 'KIM_A', CompletionFlag: '', OriginalAmount: 24000, ReducedAmount: 0, ConsumedAmount: 8500, OpenAmount: 15500 },
      { ID: 2, DocNumber: '3100048190', DocItem: '00001', DocType: 'FR', CommitmentItem: '510', LineText: 'Ex STALWART GUARDIAN fuel reserve', GLAccount: '53200', CostCentre: '3658JC', PostingDate: past5d, DueDate: in14d, PostedBy: 'CHEN_S', CompletionFlag: '', OriginalAmount: 14500, ReducedAmount: 0, ConsumedAmount: 0, OpenAmount: 14500 },
    ],

    'G4xG8 User Prefs': [],
    'G4xG8 Trial Feedback': [],
    'G4xG8 Admin Log': [],
  };
}
