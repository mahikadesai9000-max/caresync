import React, { createContext, useContext, useState, useEffect } from 'react';

const translations = {
  en: {
    appName: "CareSync",
    patientPortal: "Patient Care Portal",
    caregiverPortal: "Caregiver Dashboard",
    welcome: "Welcome",
    emergencySos: "EMERGENCY SOS",
    emergencySubtitle: "Press if you need urgent help",
    sosSent: "Help is on the way! Caregiver notified.",
    locationActive: "Live Location Sharing Active",
    locationDenied: "Location permission denied. Please enable GPS.",
    todayMedicines: "Today's Medicines",
    markTaken: "TAKEN",
    takenSuccess: "Good job! Marked as taken.",
    allMedsTaken: "All medicines taken for today!",
    nextAppointment: "Next Appointment",
    noAppointments: "No upcoming appointments",
    voiceMessages: "Caregiver Voice Messages",
    playMessage: "Play Message",
    pauseMessage: "Pause",
    cognitiveCheck: "Daily Memory & Voice Check",
    startTest: "Start Daily Voice Check",
    speakAnswer: "Speak Your Answer",
    listening: "Listening...",
    correct: "Correct!",
    tryAgain: "Try speaking again clearly",
    scoreRecorded: "Assessment complete! Score recorded.",
    logout: "Sign Out",
    morning: "Morning",
    afternoon: "Afternoon",
    evening: "Evening",
    night: "Night",
    language: "Language",
    dr: "Dr.",
    safeZoneStatus: "Safe in designated area",
  },
  hi: {
    appName: "केयरसिंक",
    patientPortal: "मरीज देखभाल पोर्टल",
    caregiverPortal: "देखभालकर्ता डैशबोर्ड",
    welcome: "नमस्ते",
    emergencySos: "आपातकालीन मदद (SOS)",
    emergencySubtitle: "जरूरत पड़ने पर तुरंत यह लाल बटन दबाएं",
    sosSent: "मदद रास्ते में है! देखभालकर्ता को सूचित कर दिया गया है।",
    locationActive: "लाइव लोकेशन साझा करना सक्रिय है",
    locationDenied: "स्थान की अनुमति नहीं मिली। कृपया GPS चालू करें।",
    todayMedicines: "आज की दवाइयां",
    markTaken: "दवा ले ली (Taken)",
    takenSuccess: "बहुत बढ़िया! दवा लेने के रूप में दर्ज की गई।",
    allMedsTaken: "आज की सभी दवाइयां ले ली गई हैं!",
    nextAppointment: "अगली डॉक्टर मुलाक़ात",
    noAppointments: "कोई आगामी मुलाक़ात तय नहीं है",
    voiceMessages: "परिवार के वॉयस संदेश",
    playMessage: "संदेश सुनें",
    pauseMessage: "रोकें",
    cognitiveCheck: "दैनिक स्मृति एवं आवाज़ जांच",
    startTest: "जांच शुरू करें",
    speakAnswer: "माइक में बोलकर उत्तर दें",
    listening: "सुन रहे हैं...",
    correct: "बिल्कुल सही!",
    tryAgain: "कृपया दोबारा साफ़ आवाज़ में बोलें",
    scoreRecorded: "जांच पूरी हुई! अंक सुरक्षित कर लिए गए हैं।",
    logout: "लॉग आउट",
    morning: "सुबह",
    afternoon: "दोपहर",
    evening: "शाम",
    night: "रात",
    language: "भाषा",
    dr: "डॉ.",
    safeZoneStatus: "सुरक्षित क्षेत्र में हैं",
  },
  mr: {
    appName: "केअरसिंक",
    patientPortal: "रुग्ण काळजी पोर्टल",
    caregiverPortal: "काळजीवाहू डॅशबोर्ड",
    welcome: "नमस्कार",
    emergencySos: "तातडीची मदत (SOS)",
    emergencySubtitle: "तातडीच्या मदतीसाठी हे लाल बटण दाबा",
    sosSent: "मदत येत आहे! कुटुंबियांना सूचना पाठवली आहे.",
    locationActive: "थेट स्थान (Live GPS) शेअरिंग सुरू आहे",
    locationDenied: "स्थान परवानगी नाकारली. कृपया GPS चालू करा.",
    todayMedicines: "आजची औषधे",
    markTaken: "औषध घेतले (Taken)",
    takenSuccess: "छान! औषध घेतल्याची नोंद झाली.",
    allMedsTaken: "आजची सर्व औषधे घेऊन झाली आहेत!",
    nextAppointment: "पुढील डॉक्टरांची भेट",
    noAppointments: "कोणतीही नियोजित भेट नाही",
    voiceMessages: "काळजीवाहूंचे व्हॉइस संदेश",
    playMessage: "संदेश ऐका",
    pauseMessage: "थांबवा",
    cognitiveCheck: "दैनिक स्मरणशक्ती व संवाद चाचणी",
    startTest: "चाचणी सुरू करा",
    speakAnswer: "माईकमध्ये उत्तर बोला",
    listening: "ऐकत आहे...",
    correct: "अगदी बरोबर!",
    tryAgain: "कृपया पुन्हा स्पष्ट आवाजात बोला",
    scoreRecorded: "चाचणी पूर्ण झाली! गुण नोंदवले गेले आहेत.",
    logout: "बाहेर पडा (Sign Out)",
    morning: "सकाळ",
    afternoon: "दुपार",
    evening: "संध्याकाळ",
    night: "रात्र",
    language: "भाषा",
    dr: "डॉ.",
    safeZoneStatus: "सुरक्षित क्षेत्रात आहात",
  }
};

const LanguageContext = createContext();

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState(() => localStorage.getItem('caresync_lang') || 'en');

  useEffect(() => {
    localStorage.setItem('caresync_lang', lang);
  }, [lang]);

  const t = (key) => translations[lang]?.[key] || translations.en[key] || key;

  return (
    <LanguageContext.Provider value={{ lang, setLang, t, supportedLanguages: ['en', 'hi', 'mr'] }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
