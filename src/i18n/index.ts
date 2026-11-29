/**
 * Language definitions + prompt packs (framework-free so they run in Jest and Hermes).
 *
 * Full spoken packs ship for Hindi and English; Marathi/Tamil/Telugu/Odia/Bhojpuri
 * fall back to Hindi prompts for Phase 2 (their UI labels are native-script).
 * Bhojpuri ASR/TTS uses the hi-IN locale — no Bhojpuri voice exists on Android TTS.
 */

export type LanguageCode = 'hi' | 'en' | 'mr' | 'ta' | 'te' | 'or' | 'bho';

export interface LanguageDef {
  code: LanguageCode;
  nativeName: string;
  asrLocale: string;
  ttsLocale: string;
}

export const LANGUAGES: LanguageDef[] = [
  { code: 'hi', nativeName: 'हिंदी', asrLocale: 'hi-IN', ttsLocale: 'hi-IN' },
  { code: 'en', nativeName: 'English', asrLocale: 'en-IN', ttsLocale: 'en-IN' },
  { code: 'mr', nativeName: 'मराठी', asrLocale: 'mr-IN', ttsLocale: 'mr-IN' },
  { code: 'ta', nativeName: 'தமிழ்', asrLocale: 'ta-IN', ttsLocale: 'ta-IN' },
  { code: 'te', nativeName: 'తెలుగు', asrLocale: 'te-IN', ttsLocale: 'te-IN' },
  { code: 'or', nativeName: 'ଓଡ଼ିଆ', asrLocale: 'or-IN', ttsLocale: 'or-IN' },
  { code: 'bho', nativeName: 'भोजपुरी', asrLocale: 'hi-IN', ttsLocale: 'hi-IN' },
];

export function getLanguage(code: LanguageCode): LanguageDef {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}

type Pack = Record<string, string>;

const HI: Pack = {
  voice_optin_title: 'आवाज़ की मदद?',
  voice_optin_body: 'क्या आप बोलकर सब काम करना चाहते हैं? कुछ भी टाइप नहीं करना पड़ेगा।',
  continue: 'हाँ, बोलकर',
  cancel: 'नहीं, मैनुअल',
  role_question: 'आप कौन हैं?',
  role_worker: 'मज़दूर',
  role_contractor: 'ठेकेदार',
  ask_name: 'आपका नाम क्या है?',
  ask_trade: 'आपका काम क्या है? जैसे राजमिस्त्री, मज़दूर, पेंटर',
  ask_phone: 'आपका मोबाइल नंबर क्या है? नहीं देना हो तो बोलिए "नहीं"',
  review_intro: 'जो समझा वो सुनाता हूँ',
  confirm: 'सही है',
  retry: 'दोबारा बोलें',
  skip: 'छोड़ें',
  trade_mason: 'राजमिस्त्री',
  trade_helper: 'मज़दूर / हेल्पर',
  trade_painter: 'पेंटर',
  trade_bar_bender: 'सरिया वाला',
  trade_other: 'दूसरा काम',
  unpaid_balance: 'बाकी हिसाब',
  bocw_progress: 'दिन',
  bocw_ready: '90 दिन पूरे — लेबर कार्ड के लिए तैयार!',
  not_checked_in: 'आज चेक-इन नहीं हुआ',
  on_site_since: 'साइट पर हैं',
  day_sealed: 'दिन सील हो गया',
  hold_to_speak: 'दबाकर बोलें',
  listening: 'सुन रहा हूँ…',
  thinking: 'समझ रहा हूँ…',
  speak_my_balance: 'मेरा हिसाब सुनाओ',
  err_low_confidence: 'आवाज़ साफ़ नहीं आई, थोड़ा साइड जाकर फिर बोलें',
  err_no_speech: 'कुछ सुनाई नहीं दिया, फिर बोलिए',
  rb_hours: 'घंटे',
  rb_ot: 'ओवरटाइम',
  rb_kharchi: 'खर्ची',
  rb_geofence_verified: 'साइट जीपीएस से पक्का',
  rb_mismatch: 'घंटों में फर्क — दोनों हिसाब सेव हुए',
  rb_self_logged: 'सामान्य सेव',
  rb_peer: 'साथी ने पक्का किया',
  rb_saved: 'सेव हो गया',
  rb_undo_hint: 'गलत बोला? 10 मिनट तक दुबारा बोल सकते हैं',
  rb_name_is: 'नाम',
  rb_trade_is: 'काम',
  rb_phone_is: 'नंबर',
  rb_checkin_saved: 'चेक-इन सेव हो गया',
  deal_title: 'नया काम',
  deal_contractor: 'ठेकेदार का नाम',
  deal_site: 'साइट का नाम',
  deal_rate: 'दिन की मज़दूरी',
  deal_ot_rate: 'ओवरटाइम रेट (प्रति घंटा)',
  pin_site: 'यहीं दबाकर साइट पिन करें',
  site_pinned: 'साइट पिन हो गई',
  deal_saved: 'काम सेव हो गया',
  settings_title: 'सेटिंग्स',
  voice_mode: 'आवाज़ की मदद',
  language_label: 'भाषा',
  role_switch: 'डेमो: मोड बदलें',
  worker_mode: 'मज़दूर मोड',
  contractor_mode: 'ठेकेदार मोड',
  restore_title: 'आपका पुराना हिसाब',
  continue_as: 'इसी नाम से जारी रखें',
  recovery_prompt: '12 अक्षर का रिकवरी कोड डालें',
  recovery_title: 'आपका रिकवरी कोड',
  recovery_note: 'Ise likh lein ya screenshot lein — naye phone par yahi code sab kuch wapas layega.',
  recovery_invalid: 'कोड गलत है',
  contractor_soon: 'ठेकेदार डैशबोर्ड फेज़ 3 में बनेगा',
  new_site: 'नया काम शुरू',
  my_days: 'मेरा रिकॉर्ड',
  report_tab: 'रिपोर्ट',
  coming_soon_phase3: 'यह हिस्सा फेज़ 3 में आएगा',
};

const EN: Pack = {
  voice_optin_title: 'Voice assistance?',
  voice_optin_body: 'Do everything by speaking — no typing needed.',
  continue: 'Yes, by voice',
  cancel: 'No, manual',
  role_question: 'Who are you?',
  role_worker: 'Worker',
  role_contractor: 'Contractor',
  ask_name: 'What is your name?',
  ask_trade: 'What is your work? Like mason, helper, painter',
  ask_phone: 'Your mobile number? Say "no" to skip',
  review_intro: 'Let me read back what I understood',
  confirm: 'Correct',
  retry: 'Say again',
  skip: 'Skip',
  trade_mason: 'Mason',
  trade_helper: 'Helper',
  trade_painter: 'Painter',
  trade_bar_bender: 'Bar bender',
  trade_other: 'Other work',
  unpaid_balance: 'Unpaid balance',
  bocw_progress: 'days',
  bocw_ready: '90 days complete — ready for Labour Card!',
  not_checked_in: 'Not checked in today',
  on_site_since: 'On site since',
  day_sealed: 'Day sealed',
  hold_to_speak: 'Hold to speak',
  listening: 'Listening…',
  thinking: 'Understanding…',
  speak_my_balance: 'Speak my balance',
  err_low_confidence: 'Voice was unclear, step aside and try again',
  err_no_speech: 'Heard nothing, please speak again',
  rb_hours: 'hours',
  rb_ot: 'overtime',
  rb_kharchi: 'kharchi',
  rb_geofence_verified: 'GPS verified on site',
  rb_mismatch: 'hour mismatch — both records saved',
  rb_self_logged: 'saved',
  rb_peer: 'confirmed by co-worker',
  rb_saved: 'saved',
  rb_undo_hint: 'Wrong? You can say it again for 10 minutes',
  rb_name_is: 'Name',
  rb_trade_is: 'Work',
  rb_phone_is: 'Number',
  rb_checkin_saved: 'Check-in saved',
  deal_title: 'New work',
  deal_contractor: 'Contractor name',
  deal_site: 'Site name',
  deal_rate: 'Daily wage',
  deal_ot_rate: 'Overtime rate (per hour)',
  pin_site: 'Tap here to pin the site',
  site_pinned: 'Site pinned',
  deal_saved: 'Work saved',
  settings_title: 'Settings',
  voice_mode: 'Voice assistance',
  language_label: 'Language',
  role_switch: 'Demo: switch mode',
  worker_mode: 'Worker mode',
  contractor_mode: 'Contractor mode',
  restore_title: 'Your old account',
  continue_as: 'Continue as this person',
  recovery_prompt: 'Enter the 12-character recovery code',
  recovery_title: 'Your recovery code',
  recovery_note: 'Write it down or screenshot it — this code restores everything on a new phone.',
  recovery_invalid: 'Invalid code',
  contractor_soon: 'Contractor dashboard arrives in Phase 3',
  new_site: 'New work',
  my_days: 'My record',
  report_tab: 'Report',
  coming_soon_phase3: 'This section arrives in Phase 3',
};

const PACKS: Record<LanguageCode, Pack> = {
  hi: HI,
  en: EN,
  // Phase-2 fallback: regional languages speak Hindi prompts (native-script labels above).
  mr: HI,
  ta: HI,
  te: HI,
  or: HI,
  bho: HI,
};

export function t(lang: LanguageCode, key: string, vars?: Record<string, string | number>): string {
  const pack = PACKS[lang] ?? HI;
  let out = pack[key] ?? HI[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return out;
}
