import { SEED_CATEGORIES, SEED_PRODUCTS } from './seedData';
import { Category, Language, Product } from '../types/billing';

export function tr(language: Language, en: string, te: string): string {
  return language === 'te' ? te : en;
}

export function getAppLocale(language: Language): string {
  return language === 'te' ? 'te-IN' : 'en-IN';
}

export function formatAppDate(date: Date, language: Language, withTime = false): string {
  const locale = getAppLocale(language);
  try {
    return withTime ? date.toLocaleString(locale) : date.toLocaleDateString(locale);
  } catch {
    return withTime ? date.toLocaleString('en-IN') : date.toLocaleDateString('en-IN');
  }
}

export const ENGLISH_BUSINESS_NAME = 'Sri Lakshmi Penchil Narasimha Swamy Cement Work';
export const ENGLISH_PROPRIETOR_DEFAULT = 'Armuri Prasad';
export const ENGLISH_ADDRESS_DEFAULT = 'Cement Works Yard, Main Road, Andhra Pradesh';
export const TELUGU_BUSINESS_NAME = 'శ్రీ లక్ష్మి పెంచిల్ నరసింహ స్వామి సిమెంట్ వర్క్స్';
export const TELUGU_SHORT_APP_NAME = 'ఎస్‌ఎల్‌పి బిల్లింగ్';
export const TELUGU_PROPRIETOR_DEFAULT = 'ఆర్మురి ప్రసాద్';
export const TELUGU_ADDRESS_DEFAULT = 'సిమెంట్ వర్క్స్ యార్డ్, మెయిన్ రోడ్, ఆంధ్ర ప్రదేశ్';
export const ENGLISH_FOOTER_DEFAULT = 'Thank you for choosing SLPNSCW';
export const TELUGU_FOOTER_DEFAULT = 'SLPNSCW ను ఎంచుకున్నందుకు ధన్యవాదాలు';
export const TELUGU_INVOICE_NOTES_DEFAULT = 'అన్ని ప్రీకాస్ట్ సిమెంట్ ఉత్పత్తులు పంపే ముందు నాణ్యత తనిఖీ చేయబడతాయి.';
export const TELUGU_WALKIN_CUSTOMER = 'సాధారణ కస్టమర్';

const CATEGORY_TE_MAP: Record<string, string> = {
  All: 'అన్నీ',
  Darwaja: 'దర్వాజా',
  'Ketikelu Frames': 'కెటికిలు ఫ్రేమ్స్',
  'Ventilators & Fans': 'వెంటిలేటర్లు & ఫ్యాన్లు',
  Tulasikota: 'తులసికోట',
  'Well Rings & Lids': 'గగులు & గలులు బిల్లాలు',
  'Selupu Ralu Slabs': 'సెలుపు రాళ్లు స్లాబ్స్',
  'Poles & Fencing': 'గుంజలు & కంచె స్తంభాలు',
  // Income & Expense categories
  Labour: 'లేబర్',
  'Cement & Sand': 'సిమెంట్ & ఇసుక',
  Transport: 'రవాణా',
  'Electricity & Rent': 'విద్యుత్ & అద్దె',
  'Tea & Food': 'టీ & భోజనం',
  'Tools & Repair': 'పనిముట్లు & మరమ్మత్తు',
  'Other Expense': 'ఇతర ఖర్చు',
  'Cash Sale': 'నగదు అమ్మకం',
  'Advance / Due Received': 'అడ్వాన్స్ / బాకీ వసూలు',
  'Scrap / Misc Income': 'తుక్కు / ఇతర ఆదాయం',
  'Other Income': 'ఇతర ఆదాయం',
  'Shop Income': 'షాప్ ఆదాయం',
  'Shop Expense': 'షాప్ ఖర్చు',
  'Labour Money Taken': 'లేబర్ తీసుకున్న డబ్బు',
  General: 'సాధారణ',
};

const PRODUCT_TE_BY_ID: Record<string, string> = Object.fromEntries(
  SEED_PRODUCTS.map((p) => [p.id, p.nameTe])
);

const PRODUCT_TE_BY_NAME: Record<string, string> = Object.fromEntries(
  SEED_PRODUCTS.map((p) => [p.name.toLowerCase(), p.nameTe])
);

const UNIT_TE_MAP: Record<string, string> = {
  piece: 'పీస్',
  pieces: 'పీసులు',
  frame: 'ఫ్రేమ్',
  frames: 'ఫ్రేమ్‌లు',
  ring: 'రింగ్',
  rings: 'రింగులు',
  slab: 'స్లాబ్',
  slabs: 'స్లాబ్స్',
  pole: 'స్తంభం',
  poles: 'స్తంభాలు',
  unit: 'యూనిట్',
  units: 'యూనిట్లు',
  bag: 'బస్తా',
  bags: 'బస్తాలు',
  kg: 'కేజీ',
  box: 'బాక్స్',
  set: 'సెట్',
  pair: 'జత',
  meter: 'మీటర్',
  foot: 'అడుగు',
  feet: 'అడుగులు',
};

const PAYMENT_METHOD_TE_MAP: Record<string, string> = {
  Cash: 'నగదు',
  UPI: 'యూపీఐ',
  'Bank Transfer': 'బ్యాంక్ బదిలీ',
  Other: 'ఇతర',
  Unpaid: 'చెల్లించనిది',
};

const STATUS_TE_MAP: Record<string, string> = {
  paid: 'చెల్లించినది',
  partial: 'పాక్షికం',
  pending: 'బాకీ',
  cancelled: 'రద్దు చేయబడింది',
  refunded: 'వాపసు',
  active: 'సక్రియం',
  disabled: 'నిలిపివేయబడింది',
  revoked: 'రద్దు చేయబడింది',
  authorized: 'అనుమతించబడింది',
  completed: 'పూర్తయింది',
  sent: 'పంపబడింది',
  queued: 'క్యూలో ఉంది',
  failed: 'విఫలమైంది',
  opened_share_screen: 'షేర్ స్క్రీన్ తెరవబడింది',
  accepted: 'ఆమోదించబడింది',
  admin: 'అడ్మిన్',
  cashier: 'సిబ్బంది',
  staff: 'సిబ్బంది',
  sale: 'అమ్మకం',
  restock: 'స్టాక్ చేర్పు',
  adjustment: 'సర్దుబాటు',
  return: 'వాపసు',
  income: 'ఆదాయం',
  expense: 'ఖర్చు',
  desktop: 'డెస్క్‌టాప్',
  mobile: 'మొబైల్',
  tablet: 'టాబ్లెట్',
  whatsapp: 'వాట్సాప్',
  sms: 'ఎస్‌ఎంఎస్',
  bill: 'బిల్',
  payment: 'చెల్లింపు',
  low_stock: 'తక్కువ స్టాక్',
  customer: 'కస్టమర్',
  cancellation: 'రద్దు',
  refund: 'వాపసు',
  settings: 'సెట్టింగ్స్',
  unpaid: 'చెల్లించనిది',
  device: 'పరికరం',
  generated: 'జనరేట్ చేసినది',
  uploaded: 'అప్‌లోడ్ చేసినది',
  pending_due: 'బాకీ',
  approval_request: 'ఆమోద అభ్యర్థన',
  approval_decision: 'ఆమోద నిర్ణయం',
  approved: 'ఆమోదించబడింది',
  rejected: 'తిరస్కరించబడింది',
  consumed: 'వినియోగించబడింది',
  profile_update: 'ప్రొఫైల్ మార్పు',
  bill_edit: 'బిల్ సవరణ',
  bill_delete: 'బిల్ తొలగింపు',
  stock_update: 'స్టాక్ మార్పు',
};

export function cleanTeluguProductLabel(text: string): string {
  return text
    .replace(/\bFT\b/gi, 'అడుగు')
    .replace(/\binch\b/gi, 'ఇంచ్')
    .replace(/\bin\b/gi, 'అం.');
}

export function translateBusinessName(name: string | null | undefined, language: Language): string {
  const clean = (name || '').trim();
  const isDefaultBiz =
    !clean ||
    /^sri lakshmi penchil narasimha swamy cement works?$/i.test(clean) ||
    clean.includes('శ్రీ లక్ష్మి పెంచిల్');
  if (language !== 'te') {
    return isDefaultBiz ? ENGLISH_BUSINESS_NAME : clean;
  }
  return isDefaultBiz ? TELUGU_BUSINESS_NAME : clean;
}

const OWNER_NAME_PATTERNS = /^(?:a\.?\s*prasad|armuri\s+prasad|prasad|ఎ\.?\s*ప్రసాద్|ఆర్మురి\s+ప్రసాద్|ఆమూరి\s+ప్రసాద్|ప్రసాద్)$/i;

export function translateProprietor(name: string | null | undefined, language: Language): string {
  const clean = (name || '').trim();
  if (!clean) return '';
  if (OWNER_NAME_PATTERNS.test(clean)) {
    return language === 'te' ? TELUGU_PROPRIETOR_DEFAULT : ENGLISH_PROPRIETOR_DEFAULT;
  }
  return clean;
}

export function translatePersonName(name: string | null | undefined, language: Language): string {
  const clean = (name || '').trim();
  if (!clean) return language === 'te' ? 'యూజర్' : 'User';

  const roleMatch = clean.match(/^(.*?)\s*\((Admin|Staff|Owner|అడ్మిన్|సిబ్బంది|యజమాని)\)\s*$/i);
  const base = (roleMatch ? roleMatch[1] : clean).trim();
  const rawRole = roleMatch ? roleMatch[2].toLowerCase() : '';

  let localizedBase = base;
  if (OWNER_NAME_PATTERNS.test(base)) {
    localizedBase = language === 'te' ? TELUGU_PROPRIETOR_DEFAULT : ENGLISH_PROPRIETOR_DEFAULT;
  } else if (/^(cashier|క్యాషియర్)$/i.test(base)) {
    localizedBase = language === 'te' ? 'క్యాషియర్' : 'Cashier';
  } else if (/^(admin|అడ్మిన్)$/i.test(base)) {
    localizedBase = language === 'te' ? 'అడ్మిన్' : 'Admin';
  } else if (/^(staff|సిబ్బంది)$/i.test(base)) {
    localizedBase = language === 'te' ? 'సిబ్బంది' : 'Staff';
  } else if (/^(owner|యజమాని)$/i.test(base)) {
    localizedBase = language === 'te' ? 'యజమాని' : 'Owner';
  } else if (/^(user|యూజర్)$/i.test(base)) {
    localizedBase = language === 'te' ? 'యూజర్' : 'User';
  } else if (/^armuri\s+pradeep(?:\s+kumar)?$/i.test(base) && language === 'te') {
    localizedBase = 'ఆర్మురి ప్రదీప్ కుమార్';
  } else if (/^(?:ఆర్మురి|ఆమూరి)\s+ప్రదీప్(?:\s+కుమార్)?$/i.test(base) && language === 'en') {
    localizedBase = 'Armuri Pradeep Kumar';
  }

  if (!rawRole) return localizedBase;
  const localizedRole =
    rawRole === 'admin' || rawRole === 'అడ్మిన్'
      ? language === 'te'
        ? 'అడ్మిన్'
        : 'Admin'
      : rawRole === 'owner' || rawRole === 'యజమాని'
      ? language === 'te'
        ? 'యజమాని'
        : 'Owner'
      : language === 'te'
      ? 'సిబ్బంది'
      : 'Staff';
  return `${localizedBase} (${localizedRole})`;
}

export function translateAddress(address: string | null | undefined, language: Language): string {
  const clean = (address || '').trim();
  if (!clean) return '';
  const isDefaultAddr =
    clean.toLowerCase() === 'cement works yard, main road, andhra pradesh' ||
    clean === TELUGU_ADDRESS_DEFAULT;
  if (language !== 'te') {
    return isDefaultAddr ? ENGLISH_ADDRESS_DEFAULT : clean;
  }
  return isDefaultAddr ? TELUGU_ADDRESS_DEFAULT : clean;
}

export function translateFooterMessage(message: string | null | undefined, language: Language): string {
  const clean = (message || '').trim();
  const lower = clean.toLowerCase();
  const isDefaultFooter =
    !clean ||
    lower.includes('thank you for choosing sri lakshmi') ||
    lower.includes('thank you for choosing slpnscw') ||
    lower.includes('thank you for your business') ||
    lower.includes('thank you for shopping with us') ||
    lower.includes('thank you! visit again') ||
    clean === 'శ్రీ లక్ష్మి పెంచిల్ నరసింహ స్వామి సిమెంట్ వర్క్స్‌ను ఎంచుకున్నందుకు ధన్యవాదాలు!' ||
    clean === TELUGU_FOOTER_DEFAULT;
  if (language !== 'te') {
    return isDefaultFooter ? ENGLISH_FOOTER_DEFAULT : clean;
  }
  return isDefaultFooter ? TELUGU_FOOTER_DEFAULT : clean;
}

export function translateCustomerName(name: string | null | undefined, language: Language): string {
  const clean = (name || '').trim();
  const isWalkIn =
    !clean || clean.toLowerCase() === 'walk-in customer' || clean === TELUGU_WALKIN_CUSTOMER;
  if (language !== 'te') return isWalkIn ? 'Walk-in Customer' : clean;
  return isWalkIn ? TELUGU_WALKIN_CUSTOMER : clean;
}

export function translateCategory(
  categoryName: string,
  categories: Category[] = [],
  language: Language = 'en'
): string {
  if (language !== 'te') return categoryName;
  const trimmed = (categoryName || '').trim();
  if (!trimmed) return 'సాధారణ';
  if (CATEGORY_TE_MAP[trimmed]) return CATEGORY_TE_MAP[trimmed];
  const matched = categories.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
  if (matched?.nameTe) return matched.nameTe;
  const seed = SEED_CATEGORIES.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
  if (seed?.nameTe) return seed.nameTe;
  return trimmed;
}

export function translateVariantLabel(label: string | undefined, language: Language): string {
  if (!label) return '';
  if (language !== 'te') return label;
  return label
    .replace(/Standard Round/gi, 'సాధారణ రౌండ్')
    .replace(/Heavy Duty/gi, 'హెవీ డ్యూటీ')
    .replace(/\bSmall\b/gi, 'చిన్నది')
    .replace(/\bMedium\b/gi, 'మధ్యస్థం')
    .replace(/\bLarge\b/gi, 'పెద్దది')
    .replace(/\bDoors\b/gi, 'డోర్లు')
    .replace(/\bDoor\b/gi, 'డోర్')
    .replace(/\bRing\b/gi, 'రింగ్')
    .replace(/\bFT\b/gi, 'అ.')
    .replace(/\bin\b/gi, 'అం.')
    .replace(/x/gi, '×');
}

export function translateProductName(
  product: Pick<Product, 'id' | 'name' | 'nameTe'> | null | undefined,
  language: Language,
  fallbackRawName?: string
): string {
  if (!product) {
    const raw = (fallbackRawName || '').trim();
    if (!raw) return '';
    if (language !== 'te') return raw;
    // Strip hybrid "English (Telugu)" format if previously saved that way
    const hybridMatch = raw.match(/\(([^)]+)\)\s*$/);
    if (hybridMatch && /[\u0C00-\u0C7F]/.test(hybridMatch[1])) {
      return cleanTeluguProductLabel(hybridMatch[1]);
    }
    const baseClean = raw.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
    const mapped = PRODUCT_TE_BY_NAME[baseClean];
    if (mapped) return cleanTeluguProductLabel(mapped);
    return cleanTeluguProductLabel(translateProductNameToTelugu(raw) || raw);
  }
  if (language !== 'te') return product.name;
  const te =
    product.nameTe?.trim() ||
    PRODUCT_TE_BY_ID[product.id] ||
    PRODUCT_TE_BY_NAME[product.name.toLowerCase()] ||
    translateProductNameToTelugu(product.name);
  return cleanTeluguProductLabel(te || product.name);
}

export function translateCartProductName(
  rawProductName: string,
  productId: string | undefined,
  products: Product[],
  language: Language
): string {
  if (language !== 'te') {
    // If stored as "Name (తెలుగు)", strip trailing Telugu parenthetical in English mode
    const m = rawProductName.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (m && /[\u0C00-\u0C7F]/.test(m[2])) {
      return m[1].trim();
    }
    return rawProductName;
  }
  const prod = productId ? products.find((p) => p.id === productId) : undefined;
  return translateProductName(prod, 'te', rawProductName);
}

export function translateItemsSummary(
  summary: string | undefined,
  products: Product[],
  language: Language
): string {
  if (!summary) return '';
  if (language !== 'te') return summary;
  return summary
    .split(',')
    .map((part) => {
      const trimmed = part.trim();
      const match = trimmed.match(/^(.*?)(?:\s*\(([^)]+)\))?\s*(x\s*\d+(?:\.\d+)?)$/i);
      if (!match) return translateVariantLabel(trimmed, 'te');
      const [, rawName, rawVariant, qtyPart] = match;
      const cleanRaw = rawName.trim();
      const prod = products.find(
        (p) =>
          p.name.toLowerCase() === cleanRaw.toLowerCase() ||
          (p.nameTe && p.nameTe.toLowerCase() === cleanRaw.toLowerCase()) ||
          cleanRaw.toLowerCase().startsWith(p.name.toLowerCase() + ' (')
      );
      const tName = translateProductName(prod, 'te', cleanRaw);
      const tVar = rawVariant ? ` (${translateVariantLabel(rawVariant, 'te')})` : '';
      return `${tName}${tVar} ${qtyPart.replace(/^x/i, '×')}`;
    })
    .join(', ');
}

export function translateUnit(unit: string | undefined, language: Language): string {
  const clean = (unit || 'Piece').trim();
  if (language !== 'te') return clean;
  return UNIT_TE_MAP[clean.toLowerCase()] || clean;
}

export function translatePaymentMethod(method: string | undefined, language: Language): string {
  const clean = (method || '').trim();
  if (language !== 'te') return clean;
  return PAYMENT_METHOD_TE_MAP[clean] || clean;
}

export function translateStatus(status: string | undefined, language: Language): string {
  const clean = (status || '').trim();
  if (language !== 'te') return clean;
  return STATUS_TE_MAP[clean.toLowerCase()] || clean;
}

export function translateGstType(gstType: string | undefined, language: Language): string {
  if (language !== 'te') return gstType || 'NONE';
  switch (gstType) {
    case 'CGST_SGST':
      return 'సీజీఎస్టీ + ఎస్‌జీఎస్టీ';
    case 'IGST':
      return 'ఐజీఎస్టీ';
    case 'NONE':
    default:
      return 'జీఎస్టీ లేదు';
  }
}

export function translateDeviceName(deviceName: string | undefined, language: Language): string {
  const clean = (deviceName || '').trim();
  if (language !== 'te') return clean;
  return clean
    .replace(/Modern Browser/g, 'ఆధునిక బ్రౌజర్')
    .replace(/Microsoft Edge/g, 'మైక్రోసాఫ్ట్ ఎడ్జ్')
    .replace(/Google Chrome/g, 'గూగుల్ క్రోమ్')
    .replace(/Apple Safari/g, 'ఆపిల్ సఫారీ')
    .replace(/Mozilla Firefox/g, 'మొజిల్లా ఫైర్‌ఫాక్స్')
    .replace(/Web Client/g, 'వెబ్ పరికరం');
}

export function translateSystemText(text: string | undefined, language: Language): string {
  const clean = (text || '').trim();
  if (language !== 'te' || !clean) return clean;
  if (clean.startsWith('New Bill ')) {
    return clean.replace('New Bill ', 'కొత్త బిల్ ');
  }
  if (clean.startsWith('Payment Received · ')) {
    return clean.replace('Payment Received · ', 'చెల్లింపు అందింది · ');
  }
  if (clean.startsWith('Bill Cancelled · ')) {
    return clean.replace('Bill Cancelled · ', 'బిల్ రద్దు చేయబడింది · ');
  }
  if (clean.startsWith('Refund Recorded · ')) {
    return clean.replace('Refund Recorded · ', 'వాపసు నమోదైంది · ');
  }
  if (clean.startsWith('Low Stock Alert: ')) {
    return clean.replace('Low Stock Alert: ', 'తక్కువ స్టాక్ హెచ్చరిక: ');
  }
  if (clean === 'Business Profile Updated') {
    return 'వ్యాపార ప్రొఫైల్ నవీకరించబడింది';
  }
  if (clean.startsWith('New Customer: ')) {
    return clean.replace('New Customer: ', 'కొత్త కస్టమర్: ');
  }
  if (clean.startsWith('Sold offline via ')) {
    return clean.replace('Sold offline via ', 'ఆఫ్‌లైన్ అమ్మకం · బిల్ ');
  }
  if (clean.startsWith('Sold via ')) {
    return clean.replace('Sold via ', 'అమ్మకం · బిల్ ');
  }
  if (clean.startsWith('Restocked from cancelled bill ')) {
    return clean.replace('Restocked from cancelled bill ', 'రద్దు చేసిన బిల్ నుండి స్టాక్ తిరిగి చేరింది · ');
  }
  if (clean.startsWith('Initial payment for ')) {
    return clean.replace('Initial payment for ', 'ప్రారంభ చెల్లింపు · ');
  }
  if (clean.startsWith('Offline payment for ')) {
    return clean.replace('Offline payment for ', 'ఆఫ్‌లైన్ చెల్లింపు · ');
  }
  if (clean.startsWith('Paid due for ')) {
    return clean.replace('Paid due for ', 'బాకీ చెల్లింపు · ');
  }
  if (clean.startsWith('Manual ')) {
    return clean
      .replace('Manual restock', 'మాన్యువల్ స్టాక్ చేర్పు')
      .replace('Manual adjustment', 'మాన్యువల్ సర్దుబాటు')
      .replace('Manual return', 'మాన్యువల్ వాపసు');
  }
  if (clean.startsWith('Offline ')) {
    return clean
      .replace('Offline restock', 'ఆఫ్‌లైన్ స్టాక్ చేర్పు')
      .replace('Offline adjustment', 'ఆఫ్‌లైన్ సర్దుబాటు')
      .replace('Offline return', 'ఆఫ్‌లైన్ వాపసు');
  }
  if (clean.startsWith('Edited bill ')) {
    return clean.replace('Edited bill ', 'బిల్ సవరించబడింది ').replace(' by ', ' ద్వారా: ');
  }
  if (clean.startsWith('Profile Update Request · ')) {
    return clean.replace('Profile Update Request · ', 'ప్రొఫైల్ మార్పు అభ్యర్థన · ');
  }
  if (clean.startsWith('Bill Edit Request · ')) {
    return clean.replace('Bill Edit Request · ', 'బిల్ సవరణ అభ్యర్థన · ');
  }
  if (clean.startsWith('Staff Edited ')) {
    return clean.replace('Staff Edited ', 'సిబ్బంది సవరించిన బిల్ ');
  }
  if (clean.startsWith('Profile Update Approved')) {
    return 'ప్రొఫైల్ మార్పు ఆమోదించబడింది';
  }
  if (clean.startsWith('Profile Update Rejected')) {
    return 'ప్రొఫైల్ మార్పు తిరస్కరించబడింది';
  }
  if (clean.startsWith('Bill Edit Approved · ')) {
    return clean.replace('Bill Edit Approved · ', 'బిల్ సవరణ ఆమోదించబడింది · ');
  }
  if (clean.startsWith('Bill Edit Rejected · ')) {
    return clean.replace('Bill Edit Rejected · ', 'బిల్ సవరణ తిరస్కరించబడింది · ');
  }
  if (clean.startsWith('Bill Delete Request · ')) {
    return clean.replace('Bill Delete Request · ', 'బిల్ తొలగింపు అభ్యర్థన · ');
  }
  if (clean.startsWith('Bill Delete Approved · ')) {
    return clean.replace('Bill Delete Approved · ', 'బిల్ తొలగింపు ఆమోదించబడింది · ');
  }
  if (clean.startsWith('Bill Delete Rejected · ')) {
    return clean.replace('Bill Delete Rejected · ', 'బిల్ తొలగింపు తిరస్కరించబడింది · ');
  }
  if (clean.startsWith('Offline Bill Synced · ')) {
    return clean.replace('Offline Bill Synced · ', 'ఆఫ్‌లైన్ బిల్ సింక్ అయింది · ');
  }
  if (clean.startsWith('Bill Deleted · ')) {
    return clean.replace('Bill Deleted · ', 'బిల్ తొలగించబడింది · ');
  }

  const billedMatch = clean.match(/^(.+?)\s+billed\s+(.+?)\s+for\s+₹([0-9.,]+)\s*\(([^)]+)\)\.?$/i);
  if (billedMatch) {
    const [, actor, cust, amt, st] = billedMatch;
    return `${translatePersonName(actor, 'te')} · ${translateCustomerName(cust, 'te')} కు ₹${amt} బిల్ చేయబడింది (${translateStatus(st, 'te')}).`;
  }

  const payMatch = clean.match(/^₹([0-9.,]+)\s+received via\s+(.+?)\s+from\s+(.+?)\.?$/i);
  if (payMatch) {
    const [, amt, method, cust] = payMatch;
    return `${translateCustomerName(cust, 'te')} నుండి ${translatePaymentMethod(method, 'te')} ద్వారా ₹${amt} అందింది.`;
  }

  const cancelMatch = clean.match(/^(.+?)\s+cancelled\s+([^\s.]+)\.\s*Reason:\s*(.+)$/i);
  if (cancelMatch) {
    const [, actor, billNo, reason] = cancelMatch;
    return `${translatePersonName(actor, 'te')} బిల్ ${billNo} ను రద్దు చేశారు. కారణం: ${reason}`;
  }

  const refundMatch = clean.match(/^₹([0-9.,]+)\s+refunded via\s+(.+?)\.\s*Reason:\s*(.+)$/i);
  if (refundMatch) {
    const [, amt, method, reason] = refundMatch;
    return `${translatePaymentMethod(method, 'te')} ద్వారా ₹${amt} వాపసు చేయబడింది. కారణం: ${reason}`;
  }

  const lowStockMatch = clean.match(/^Remaining stock is\s+(-?\d+(?:\.\d+)?)\s+(.+?)\s+after\s+([^\s.]+)\.?$/i);
  if (lowStockMatch) {
    const [, qty, unit, billNo] = lowStockMatch;
    return `బిల్ ${billNo} తర్వాత మిగిలిన స్టాక్: ${qty} ${translateUnit(unit, 'te')}.`;
  }

  const custMatch = clean.match(/^(.+?)\s+registered customer\s+(.+?)\.?$/i);
  if (custMatch) {
    const [, actor, cust] = custMatch;
    return `${translatePersonName(actor, 'te')} కొత్త కస్టమర్ ${cust} ను నమోదు చేశారు.`;
  }

  const bizUpdMatch = clean.match(/^(.+?)\s+updated business configuration\.?$/i);
  if (bizUpdMatch) {
    return `${translatePersonName(bizUpdMatch[1], 'te')} వ్యాపార సెట్టింగ్స్‌ను నవీకరించారు.`;
  }

  if (clean.startsWith('Stock Update Request · ')) {
    return clean.replace('Stock Update Request · ', 'స్టాక్ మార్పు అభ్యర్థన · ');
  }
  if (clean.startsWith('Stock Updated (Approved) · ')) {
    return clean.replace('Stock Updated (Approved) · ', 'స్టాక్ నవీకరించబడింది (ఆమోదించబడింది) · ');
  }
  if (clean.startsWith('Stock Update Rejected · ')) {
    return clean.replace('Stock Update Rejected · ', 'స్టాక్ మార్పు తిరస్కరించబడింది · ');
  }

  return clean
    .replace(/\bArmuri Prasad\b/gi, TELUGU_PROPRIETOR_DEFAULT)
    .replace(/\bA\.?\s*Prasad\b/gi, TELUGU_PROPRIETOR_DEFAULT)
    .replace(/\bWalk-in Customer\b/gi, TELUGU_WALKIN_CUSTOMER)
    .replace(/\bCash Sale\b/gi, 'నగదు అమ్మకం')
    .replace(/\bUPI\b/g, 'యూపీఐ')
    .replace(/\bCash\b/gi, 'నగదు')
    .replace(/\bBank Transfer\b/gi, 'బ్యాంక్ బదిలీ');
}

const PRODUCT_WORD_TE_DICT: Record<string, string> = {
  cement: 'సిమెంట్',
  concrete: 'కాంక్రీట్',
  precast: 'ప్రీకాస్ట్',
  rcc: 'ఆర్‌సిసి',
  pcc: 'పిసిసి',
  darwaja: 'దర్వాజా',
  door: 'డోర్',
  doors: 'డోర్లు',
  frame: 'ఫ్రేమ్',
  frames: 'ఫ్రేమ్స్',
  ketikelu: 'కెటికిలు',
  window: 'కిటికీ',
  windows: 'కిటికీలు',
  ventilator: 'వెంటిలేటర్',
  ventilators: 'వెంటిలేటర్లు',
  fan: 'ఫ్యాన్',
  fans: 'ఫ్యాన్లు',
  exhaust: 'ఎగ్జాస్ట్',
  tulasikota: 'తులసికోట',
  tulasi: 'తులసి',
  kota: 'కోట',
  gajulu: 'గగులు',
  well: 'బావి',
  bore: 'బోరు',
  borewell: 'బోరువెల్',
  ring: 'రింగ్',
  rings: 'రింగులు',
  billa: 'బిల్లా',
  billalu: 'బిల్లాలు',
  lid: 'మూత',
  lids: 'మూతలు',
  cover: 'కవర్',
  covers: 'కవర్లు',
  plate: 'ప్లేట్',
  plates: 'ప్లేట్లు',
  cap: 'క్యాప్',
  base: 'బేస్',
  selupu: 'సెలుపు',
  ralu: 'రాళ్లు',
  rallu: 'రాళ్లు',
  slab: 'స్లాబ్',
  slabs: 'స్లాబ్స్',
  gunjalu: 'గుంజలు',
  pole: 'స్తంభం',
  poles: 'స్తంభాలు',
  pillar: 'పిల్లర్',
  pillars: 'పిల్లర్లు',
  column: 'కాలమ్',
  columns: 'కాలమ్స్',
  fencing: 'కంచె',
  fence: 'కంచె',
  post: 'పోస్ట్',
  posts: 'పోస్టులు',
  pipe: 'పైపు',
  pipes: 'పైపులు',
  hume: 'హ్యూమ్',
  culvert: 'కల్వర్ట్',
  bend: 'బెండ్',
  elbow: 'ఎల్బో',
  collar: 'కాలర్',
  brick: 'ఇటుక',
  bricks: 'ఇటుకలు',
  block: 'బ్లాక్',
  blocks: 'బ్లాక్స్',
  hollow: 'హాలో',
  solid: 'సాలిడ్',
  flyash: 'ఫ్లైయాష్',
  paver: 'పేవర్',
  pavers: 'పేవర్లు',
  interlock: 'ఇంటర్‌లాక్',
  kerb: 'కర్బ్',
  curb: 'కర్బ్',
  tile: 'టైల్',
  tiles: 'టైల్స్',
  compound: 'కాంపౌండ్',
  boundary: 'సరిహద్దు',
  wall: 'గోడ',
  walls: 'గోడలు',
  gate: 'గేట్',
  tank: 'ట్యాంక్',
  tanks: 'ట్యాంకులు',
  septic: 'సెప్టిక్',
  chamber: 'ఛాంబర్',
  water: 'నీటి',
  drain: 'డ్రైన్',
  drainage: 'డ్రైనేజ్',
  gutter: 'గట్టర్',
  manhole: 'మ్యాన్‌హోల్',
  jali: 'జాలి',
  jaali: 'జాలి',
  grill: 'గ్రిల్',
  grills: 'గ్రిల్స్',
  design: 'డిజైన్',
  designer: 'డిజైనర్',
  fancy: 'ఫ్యాన్సీ',
  plain: 'ప్లెయిన్',
  smooth: 'స్మూత్',
  heavy: 'హెవీ',
  duty: 'డ్యూటీ',
  strong: 'స్ట్రాంగ్',
  super: 'సూపర్',
  special: 'స్పెషల్',
  deluxe: 'డీలక్స్',
  premium: 'ప్రీమియం',
  standard: 'స్టాండర్డ్',
  normal: 'నార్మల్',
  regular: 'రెగ్యులర్',
  mini: 'మినీ',
  small: 'చిన్న',
  medium: 'మధ్యస్థ',
  big: 'పెద్ద',
  large: 'పెద్ద',
  jumbo: 'జంబో',
  extra: 'అదనపు',
  full: 'ఫుల్',
  half: 'హాఫ్',
  long: 'పొడవు',
  short: 'చిన్న',
  wide: 'వెడల్పు',
  thick: 'మందం',
  thin: 'సన్నని',
  flat: 'ఫ్లాట్',
  round: 'రౌండ్',
  square: 'చదరపు',
  corner: 'కార్నర్',
  double: 'డబుల్',
  single: 'సింగిల్',
  sand: 'ఇసుక',
  gravel: 'కంకర',
  metal: 'కంకర',
  chips: 'చిప్స్',
  dust: 'డస్ట్',
  stone: 'రాయి',
  stones: 'రాళ్లు',
  granite: 'గ్రానైట్',
  marble: 'మార్బుల్',
  kadapa: 'కడప',
  steel: 'స్టీల్',
  iron: 'ఇనుము',
  rod: 'రాడ్',
  rods: 'రాడ్లు',
  bar: 'బార్',
  bars: 'బార్లు',
  wire: 'వైర్',
  binding: 'బైండింగ్',
  mesh: 'మెష్',
  net: 'నెట్',
  sheet: 'షీట్',
  sheets: 'షీట్లు',
  roof: 'రూఫ్',
  flower: 'పూల',
  pot: 'కుండీ',
  pots: 'కుండీలు',
  garden: 'గార్డెన్',
  tree: 'చెట్టు',
  guard: 'గార్డ్',
  bench: 'బెంచ్',
  chair: 'కుర్చీ',
  table: 'టేబుల్',
  stand: 'స్టాండ్',
  sink: 'సింక్',
  basin: 'బేసిన్',
  kitchen: 'వంటగది',
  bathroom: 'బాత్రూమ్',
  toilet: 'టాయిలెట్',
  step: 'మెట్టు',
  steps: 'మెట్లు',
  stair: 'మెట్లు',
  railing: 'రైలింగ్',
  baluster: 'బాలుస్టర్',
  arch: 'ఆర్చ్',
  border: 'బార్డర్',
  chaukhat: 'చౌకట్',
  lintel: 'లింటెల్',
  beam: 'బీమ్',
  mould: 'మౌల్డ్',
  mold: 'మౌల్డ్',
  plaster: 'ప్లాస్టర్',
  putty: 'పుట్టీ',
  paint: 'పెయింట్',
  primer: 'ప్రైమర్',
  chemical: 'కెమికల్',
  adhesive: 'అడెసివ్',
  waterproof: 'వాటర్‌ప్రూఫ్',
  mortar: 'మోర్టార్',
  grout: 'గ్రౌట్',
  mix: 'మిక్స్',
  ready: 'రెడీ',
  nail: 'మేకు',
  nails: 'మేకులు',
  screw: 'స్క్రూ',
  bolt: 'బోల్ట్',
  hinge: 'హింజ్',
  handle: 'హ్యాండిల్',
  lock: 'తాళం',
  bucket: 'బకెట్',
  drum: 'డ్రమ్',
  rope: 'తాడు',
  bag: 'బస్తా',
  bags: 'బస్తాలు',
  white: 'తెల్ల',
  red: 'ఎర్ర',
  black: 'నల్ల',
  blue: 'నీలం',
  green: 'ఆకుపచ్చ',
  yellow: 'పసుపు',
  brown: 'గోధుమ',
  grey: 'బూడిద',
  gray: 'బూడిద',
  gold: 'గోల్డ్',
  silver: 'సిల్వర్',
  new: 'కొత్త',
  old: 'పాత',
  top: 'పైభాగం',
  bottom: 'అడుగు',
  side: 'పక్క',
  front: 'ముందు',
  back: 'వెనుక',
  center: 'మధ్య',
  middle: 'మధ్య',
  temple: 'ఆలయ',
  kalasam: 'కలశం',
  deepam: 'దీపం',
  lamp: 'దీపం',
  lotus: 'కమలం',
  lion: 'సింహం',
  statue: 'విగ్రహం',
  kodada: 'కొడద',
  ft: 'అడుగు',
  feet: 'అడుగులు',
  foot: 'అడుగు',
  inch: 'ఇంచ్',
  inches: 'ఇంచులు',
  meter: 'మీటర్',
  metre: 'మీటర్',
  mm: 'మి.మీ.',
  cm: 'సెం.మీ.',
  kg: 'కేజీ',
  ton: 'టన్ను',
  ltr: 'లీటర్',
  piece: 'పీస్',
  pieces: 'పీసులు',
  set: 'సెట్',
  pair: 'జత',
  box: 'బాక్స్',
  bundle: 'కట్ట',
  roll: 'రోల్',
  packet: 'ప్యాకెట్',
  unit: 'యూనిట్',
  size: 'సైజు',
  work: 'వర్క్',
  works: 'వర్క్స్',
  product: 'ఉత్పత్తి',
  item: 'వస్తువు',
};

const TE_CONSONANTS: Array<[string, string]> = [
  ['ksh', 'క్ష'],
  ['chh', 'ఛ'],
  ['ck', 'క'],
  ['kh', 'ఖ'],
  ['gh', 'ఘ'],
  ['ch', 'చ'],
  ['jh', 'ఝ'],
  ['th', 'థ'],
  ['dh', 'ధ'],
  ['ph', 'ఫ'],
  ['bh', 'భ'],
  ['sh', 'ష'],
  ['ng', 'ంగ'],
  ['k', 'క'],
  ['g', 'గ'],
  ['c', 'క'],
  ['j', 'జ'],
  ['t', 'ట'],
  ['d', 'డ'],
  ['n', 'న'],
  ['p', 'ప'],
  ['f', 'ఫ'],
  ['b', 'బ'],
  ['m', 'మ'],
  ['y', 'య'],
  ['r', 'ర'],
  ['l', 'ల'],
  ['v', 'వ'],
  ['w', 'వ'],
  ['s', 'స'],
  ['h', 'హ'],
  ['z', 'జ'],
  ['q', 'క'],
  ['x', 'క్స'],
];

const TE_VOWELS_INDEPENDENT: Array<[string, string]> = [
  ['aa', 'ఆ'],
  ['ee', 'ఈ'],
  ['ea', 'ఈ'],
  ['oo', 'ఊ'],
  ['ai', 'ఐ'],
  ['au', 'ఔ'],
  ['ou', 'ఔ'],
  ['ow', 'ఔ'],
  ['a', 'అ'],
  ['i', 'ఇ'],
  ['u', 'ఉ'],
  ['e', 'ఎ'],
  ['o', 'ఒ'],
];

const TE_VOWELS_MATRA: Array<[string, string]> = [
  ['aa', 'ా'],
  ['ee', 'ీ'],
  ['ea', 'ీ'],
  ['oo', 'ూ'],
  ['ai', 'ై'],
  ['au', 'ౌ'],
  ['ou', 'ౌ'],
  ['ow', 'ౌ'],
  ['a', ''],
  ['i', 'ి'],
  ['u', 'ు'],
  ['e', 'ె'],
  ['o', 'ొ'],
];

function transliterateEnglishWordToTelugu(word: string): string {
  const lower = word.toLowerCase();
  if (PRODUCT_WORD_TE_DICT[lower]) return PRODUCT_WORD_TE_DICT[lower];

  // Try stripping simple trailing plural 's' for dictionary hits (e.g. "buckets" -> "బకెట్")
  if (lower.length > 3 && lower.endsWith('s') && PRODUCT_WORD_TE_DICT[lower.slice(0, -1)]) {
    return PRODUCT_WORD_TE_DICT[lower.slice(0, -1)];
  }

  const numUnitMatch = lower.match(/^(\d+(?:\.\d+)?)(ft|feet|foot|inch|inches|in|mm|cm|kg|ltr|m)$/);
  if (numUnitMatch) {
    const [, num, unit] = numUnitMatch;
    const mappedUnit =
      PRODUCT_WORD_TE_DICT[unit === 'in' ? 'inch' : unit === 'm' ? 'meter' : unit] || unit;
    return `${num} ${mappedUnit}`;
  }

  // Handle common English suffixes cleanly
  let working = lower;
  let suffixTe = '';
  if (working.length > 4 && working.endsWith('tion')) {
    working = working.slice(0, -4);
    suffixTe = 'షన్';
  } else if (working.length > 4 && working.endsWith('sion')) {
    working = working.slice(0, -4);
    suffixTe = 'షన్';
  }

  let out = '';
  let i = 0;
  while (i < working.length) {
    const slice = working.slice(i);
    if (!/[a-z]/.test(slice[0])) {
      out += slice[0];
      i += 1;
      continue;
    }

    // Silent trailing 'e' after a consonant in words of length >= 3 (e.g., plate, base, cone)
    if (slice === 'e' && working.length >= 3 && i > 0 && !/[aeiou]/.test(working[i - 1])) {
      i += 1;
      continue;
    }

    const vowelInd = TE_VOWELS_INDEPENDENT.find(([k]) => slice.startsWith(k));
    if (vowelInd) {
      out += vowelInd[1];
      i += vowelInd[0].length;
      continue;
    }

    // Soft 'c' before e/i/y sounds like 'స' (e.g., center, cement, cylinder)
    let matchedKey = '';
    let matchedChar = '';
    if (slice[0] === 'c' && slice.length > 1 && /[eiy]/.test(slice[1])) {
      matchedKey = 'c';
      matchedChar = 'స';
    } else {
      const cons = TE_CONSONANTS.find(([k]) => slice.startsWith(k));
      if (cons) {
        matchedKey = cons[0];
        matchedChar = cons[1];
      }
    }

    if (matchedKey) {
      i += matchedKey.length;
      // Collapse identical doubled single consonants cleanly (e.g., ll, tt, pp, ss, rr)
      if (
        matchedKey.length === 1 &&
        i < working.length &&
        working[i] === matchedKey &&
        /[bcdfglmnprstz]/.test(matchedKey)
      ) {
        i += 1;
      }

      const after = working.slice(i);
      // If remaining is only a silent final 'e', treat consonant as word-final with halant
      if (after === 'e' && working.length >= 3) {
        out += matchedChar + '్';
        i += 1;
        continue;
      }

      const matra = TE_VOWELS_MATRA.find(([k]) => after.startsWith(k));
      if (matra) {
        // Long 'a' before single consonant + silent final 'e' sounds like 'ే' (e.g., plate -> ప్లేట్)
        if (
          matra[0] === 'a' &&
          after.length === 3 &&
          /[bcdfghjklmnpqrstvwxyz]e$/.test(after)
        ) {
          out += matchedChar + 'ే';
        } else {
          out += matchedChar + matra[1];
        }
        i += matra[0].length;
      } else {
        out += matchedChar + '్';
      }
      continue;
    }

    out += slice[0];
    i += 1;
  }

  return out + suffixTe;
}

export function translateProductNameToTelugu(input: string): string {
  const clean = (input || '').trim();
  if (!clean) return '';

  if (/[\u0C00-\u0C7F]/.test(clean) && !/[A-Za-z]/.test(clean)) {
    return clean;
  }

  const exactCatalog = PRODUCT_TE_BY_NAME[clean.toLowerCase()];
  if (exactCatalog) return exactCatalog;

  const tokens = clean.split(/([()\-/,&+\s]+)/);
  return tokens
    .map((tok) => {
      if (!tok || /^([()\-/,&+\s]+)$/.test(tok)) return tok;
      if (/^[\d.×xX]+$/.test(tok)) return tok;
      if (/[\u0C00-\u0C7F]/.test(tok)) return tok;
      return transliterateEnglishWordToTelugu(tok);
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getCopyrightNoticeLocalized(businessName?: string | null, language: Language = 'en'): string {
  const year = new Date().getFullYear();
  const owner = translateBusinessName(businessName, language);
  if (language === 'te') {
    return `© ${year} ${owner}. సర్వ హక్కులు ప్రత్యేకించబడినవి.`;
  }
  return `© ${year} ${owner}. All Rights Reserved.`;
}
