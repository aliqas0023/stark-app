"use strict";

/* The app's own words (menus, buttons, messages) in Arabic and English.
   Stark's answers follow the person's own language separately (see brain.js). */
const I18n = (() => {
  const ar = {
    newChat: "محادثة جديدة", you: "أنت", settings: "الإعدادات", menu: "القائمة", brain: "العقل",
    searchChats: "ابحث في المحادثات", typeMessage: "اكتب رسالتك", add: "إضافة", dictate: "تحدّث بدلاً من الكتابة",
    voiceChat: "محادثة صوتية", stop: "إيقاف", send: "إرسال", back: "رجوع",
    greeting: "مرحباً، كيف يمكنني مساعدتك؟", greetMorning: "صباح الخير", greetDay: "أهلاً", greetEvening: "مساء الخير",
    greetNight: "سهرة سعيدة", greetName: "{part} يا {name}",
    setupText: "ليعمل Stark، اربطه باللابتوب مرة واحدة: في Stark على اللابتوب افتح الإعدادات واضغط «اربط هاتفي»، ثم صوّر الرمز.",
    setupScan: "صوّر رمز اللابتوب", setupManual: "أو أدخل المفاتيح بنفسك",
    groupBrain: "العقل", rowMode: "طريقة العمل", rowOnline: "العقل عبر الإنترنت", rowLocal: "العقل دون إنترنت",
    rowProfile: "الاسم والشخصية", rowVoice: "الصوت", groupGeneral: "عام", rowLanguage: "اللغة",
    rowData: "المحادثات والبيانات", rowAbout: "حول Stark",
    modeAuto: "تلقائي", modeAutoHint: "يستخدم العقل الأقوى عبر الإنترنت، وينتقل إلى العقل الموجود على الهاتف عند انقطاع الإنترنت.",
    modeOnline: "عبر الإنترنت فقط", modeOnlineHint: "أقوى وأسرع.",
    modeLocal: "على الهاتف فقط", modeLocalHint: "لا يخرج شيء من هاتفك. أبطأ وأبسط.",
    keysHint: "يعمل Stark تلقائياً عبر خادمه دون أي مفتاح. الخادم لا يحفظ محادثاتك، ومحادثاتك تبقى على هذا الهاتف فقط. إن أردت حدّاً خاصاً بك، أدخل مفتاح Groq مجانياً خاصاً بك هنا.",
    keysScan: "اربط باللابتوب (صوّر الرمز)", keysScanHint: "في Stark على اللابتوب: الإعدادات، الهاتف، اربط هاتفي.",
    groqKey: "مفتاح Groq", geminiKey: "مفتاح Gemini", saveKeys: "احفظ المفاتيح", keysLocal: "تُحفظ المفاتيح على هاتفك فقط.",
    keySavedPh: "محفوظ. الصق مفتاحاً جديداً لاستبداله", groqPh: "الصق مفتاح Groq هنا", geminiPh: "الصق مفتاح Gemini هنا",
    localHint: "عقل صغير يُنزَّل على هاتفك ويعمل دون إنترنت. أبطأ وأبسط من عقل الإنترنت، لكنه مفيد عند انقطاعه.",
    localRemove: "احذف العقل من الهاتف",
    userName: "اسمك (ليحيّيك به)", botName: "اسم المساعد", personality: "الشخصية", save: "احفظ",
    voiceAr: "الصوت العربي", voiceEn: "الصوت الإنجليزي", voiceHint: "دون إنترنت، يستخدم صوت الهاتف نفسه.",
    wipeAll: "احذف كل المحادثات", dataCount: "لديك {n} محادثة محفوظة على هذا الهاتف.",
    checkUpdate: "تحقق من التحديثات",
    credits: "مبني بمكونات مفتوحة المصدر: Capacitor (MIT)، wllama وllama.cpp (MIT)، marked (MIT)، DOMPurify (Apache 2.0 / MPL 2.0)، highlight.js (BSD)، jsQR (Apache 2.0)، وخطوط IBM Plex Sans Arabic وReem Kufi (OFL).",
    version: "الإصدار {v}", browserSuffix: " (المتصفح)",
    listening: "أستمع إليك… تحدّث", thinking: "أفكر…", speaking: "أتحدث…", end: "إنهاء",
    scanAim: "وجّه الكاميرا نحو الرمز على شاشة اللابتوب", cancel: "إلغاء",
    langAuto: "حسب لغة الهاتف", langAr: "العربية", langEn: "English",
    memoryFull: "الذاكرة ممتلئة: احذف محادثات قديمة.", copied: "تم النسخ.", copyFailed: "تعذّر النسخ.",
    chipAuto: "تلقائي", chipOnline: "عبر الإنترنت", chipLocal: "على الهاتف", chipOnPhone: " · على الهاتف", chipOffline: " · دون إنترنت",
    copy: "نسخ", listen: "استماع", retry: "أجب مرة أخرى", badgeLocal: "من العقل الموجود على الهاتف",
    image: "صورة", imageSuffix: " (صورة)",
    today: "اليوم", yesterday: "أمس", last7: "آخر 7 أيام", last30: "آخر 30 يوماً",
    noResults: "لا توجد نتائج.", chatsHere: "ستظهر محادثاتك هنا.", chatDefault: "محادثة",
    rename: "إعادة التسمية", newNamePrompt: "الاسم الجديد:", deleteChat: "حذف المحادثة", confirmDelete: "حذف \"{title}\"؟",
    notDownloaded: "غير منزَّل بعد", downloadLocalFirst: "نزّل العقل الموجود على الهاتف أولاً.",
    whoAnswers: "من يجيبك؟", sheetAutoHint: "الأقوى عبر الإنترنت، والموجود على الهاتف عند انقطاعه.",
    takePhoto: "التقاط صورة", fromAlbum: "صورة من الألبوم",
    localNoImages: "العقل الموجود على الهاتف لا يرى الصور. حاول عند عودة الإنترنت.",
    loadingLocal: "جارٍ تشغيل العقل الموجود على الهاتف… {p}%",
    offlineAnswered: "لا يوجد إنترنت، فأجابك العقل الموجود على الهاتف",
    offlineHint: " وإذا نزّلت العقل الموجود على الهاتف من الإعدادات، فسيجيبك دون إنترنت.",
    truncated: "الجواب طويل وانقطع. اكتب \"أكمل\" لأكمله.", errorPrefix: "حدث خطأ: ", remove: "إزالة",
    imageOpenFailed: "تعذّر فتح الصورة.", voiceNeedsNet: "المحادثة الصوتية تحتاج إلى إنترنت.",
    voiceLocal: "يجيبك العقل الموجود على الهاتف", cameraPermission: "اسمح لـ Stark باستخدام الكاميرا ليصوّر الرمز.",
    notStarkCode: "هذا ليس رمز Stark.", linked: "تم الربط باللابتوب. Stark جاهز.",
    localReady: "منزَّل وجاهز", localSize: "يُنزَّل مرة واحدة ({size})", sizeGB: "{n} غيغابايت", sizeMB: "{n} ميغابايت",
    downloadNeedsNet: "التنزيل يحتاج إلى إنترنت.",
    confirmDownload: "تنزيل \"{title} · {detail}\"؟ حجمه {size}. يُفضَّل عبر الواي فاي.",
    downloading: "جارٍ التنزيل… أبقِ التطبيق مفتوحاً.", downloadingP: "جارٍ التنزيل… {p}%",
    downloadDone: "اكتمل. العقل الموجود على الهاتف جاهز.", localReadyShort: "العقل الموجود على الهاتف جاهز.",
    downloadFailed: "لم يكتمل التنزيل: ",
    keysOwn: "مفاتيحك", keysServer: "خادم Stark", keysNone: "غير مربوط",
    updated: "تم تحديث Stark إلى {v} ✓", updateDownloading: "جارٍ تنزيل التحديث…",
    allowInstall: "اسمح لـ Stark بتثبيت تحديثاته، ثم اضغط «نزّله» مرة أخرى.",
    updateReady: "التحديث {v} جاهز.", updateAvailable: "يتوفر إصدار جديد: {v}.",
    updateNow: "حدّث الآن", downloadNew: "نزّل الإصدار الجديد", updatesPhoneOnly: "التحديثات تعمل في تطبيق الهاتف.",
    upToDate: "لديك أحدث إصدار ({v}).", newVersionTitle: "إصدار جديد من Stark: {v}",
    installAltStore: "نزّله عبر AltStore", installApk: "نزّله وثبّته", later: "لاحقاً",
    updateCheckFailed: "تعذّر التحقق الآن. حاول لاحقاً.",
    noKeyTyped: "لم تكتب مفتاحاً.", keysSaved: "تم حفظ المفاتيح.", saved: "تم الحفظ.",
    confirmRemoveLocal: "حذف العقل الموجود على الهاتف؟ يمكنك تنزيله مرة أخرى.", removed: "تم الحذف.",
    confirmWipe: "حذف كل المحادثات من الهاتف؟ لا يمكن التراجع.", wiped: "تم حذف المحادثات.",
    noMic: "هذا الجهاز لا يدعم الميكروفون.", micPermission: "لا يستطيع Stark سماعك: اسمح له باستخدام الميكروفون من الإعدادات.",
    sttNeedsNet: "تحويل الصوت إلى كتابة يحتاج إلى إنترنت.", sttOffline: "لا يوجد إنترنت، فتعذّر تحويل الصوت إلى كتابة.",
    sttLimit: "انتهى حد الصوت المجاني حالياً. حاول بعد قليل.", sttFailed: "تعذّر تحويل الصوت إلى كتابة.",
    ttsLimit: "انتهى حد الصوت المجاني.", ttsFailed: "صوت Groq لم يعمل.", usePhoneVoice: " سيُستخدم صوت الهاتف.",
    codeOnScreen: " الكود موجود على الشاشة. ",
    nKey: "أحد المفاتيح غير صحيح. راجع الإعدادات.", nNet: "لا يوجد إنترنت الآن. تحقق من الاتصال وحاول مرة أخرى.",
    nNoKey: "لا يوجد عقل متاح. افتح الإعدادات وأدخل مفتاح Groq، أو نزّل العقل الموجود على الهاتف.",
    nAll: "كل العقول مشغولة أو انتهى حدها المجاني الآن. حاول بعد دقيقة.",
    mFast: "سريع", mFastNote: "يناسب أغلب الهواتف.", mSmart: "أذكى", mSmartNote: "يفهم أفضل، لكنه أبطأ ويحتاج هاتفاً بذاكرة كافية.",
    lUnknown: "عقل غير معروف.", lBusy: "يجري تنزيل عقل الآن.", lStopped: "توقف العقل الموجود على الهاتف: ",
    lFailed: "تعذّر على العقل الموجود على الهاتف الإجابة ({code}).",
    lMissing: "العقل الموجود على الهاتف غير منزَّل. نزّله من الإعدادات، العقل دون إنترنت.",
    lStartFailed: "تعذّر تشغيل العقل الموجود على الهاتف: ",
    rowSub: "الاشتراك", subFree: "مجاني", subPro: "مشترك", rowSubFree: "مجاني · {used}/{limit}", rowSubPro: "مشترك",
    subFreeDetail: "{n} رسالة يومياً", subProDetail: "{n} رسالة يومياً حتى {date}", subUsed: "استخدمت {used} من {limit} اليوم",
    subHow: "كيف أشترك؟",
    subPitch: "الاشتراك الشهري يفتح {n} رسالة يومياً لمدة 30 يوماً. ادفع لصاحب التطبيق، وسيرسل لك كوداً تُدخله هنا.",
    subPrice: "السعر: {price}", subContact: "تواصل للاشتراك", subCode: "كود الاشتراك", subRedeem: "فعّل الكود",
    subOwnKey: "أنت تستخدم مفتاح Groq الخاص بك، لذا لا يطبّق Stark عليك أي حد.",
    subOffline: "تعذّر الاتصال بخادم Stark الآن.", subActivated: "تم تفعيل الاشتراك حتى {date} ✓",
    codeUnknown: "هذا الكود غير صحيح.", codeExpired: "انتهت مدة هذا الكود.", codeUsed: "استُخدم هذا الكود على هواتف كثيرة.",
    codeBad: "اكتب الكود كما وصلك، مثل STARK-XXXX-XXXX-XXXX.", tryAgain: "حدث خطأ. حاول مرة أخرى.",
    nLimitFree: "انتهت رسائلك المجانية لهذا اليوم ({n} رسالة). اشترك لتحصل على {pro} رسالة يومياً، أو عُد غداً.",
    nLimitPro: "انتهت رسائل اليوم ({n} رسالة). تتجدد عند منتصف الليل.",
    limitLocal: "انتهت رسائل اليوم، فأجابك العقل الموجود على الهاتف", subscribe: "اشترك", leftFew: "تبقّى لك اليوم {n} من الرسائل.",
    ownerOpen: "أنا صاحب التطبيق", ownerTitle: "صاحب التطبيق",
    ownerHint: "من هنا تصنع أكواد الاشتراك لتبيعها. يحتاج هذا إلى مفتاح المالك، وهو يُصنع على هاتفك ولا يخرج منه إلا إلى GitHub عندما تضعه أنت.",
    ownerNew: "أنشئ مفتاح المالك", ownerPaste: "أو الصق مفتاح المالك",
    ownerKeyHint: "انسخ المفتاح وضعه في GitHub كسرّ باسم STARK_OWNER_KEY، ثم انتظر انتهاء البناء. لا تشاركه مع أحد.",
    ownerCopy: "انسخ مفتاح المالك", ownerMakeTitle: "إصدار كود", ownerMake: "اصنع كوداً لمدة 30 يوماً",
    ownerMade: "الأكواد التي صنعتها", ownerNotOwner: "الخادم لم يقبل مفتاح المالك. تأكد أنه نفس المفتاح الموجود في GitHub.",
    ownerNotReady: "الخادم ليس جاهزاً بعد لصنع الأكواد.", ownerForget: "احذف مفتاح المالك من هذا الهاتف",
    confirmOwnerForget: "حذف مفتاح المالك من هذا الهاتف؟", ownerMadeToast: "تم صنع الكود ونسخه ✓",
  };

  const en = {
    newChat: "New chat", you: "You", settings: "Settings", menu: "Menu", brain: "Brain",
    searchChats: "Search chats", typeMessage: "Message Stark", add: "Add", dictate: "Dictate",
    voiceChat: "Voice chat", stop: "Stop", send: "Send", back: "Back",
    greeting: "Hi, how can I help?", greetMorning: "Good morning", greetDay: "Hello", greetEvening: "Good evening",
    greetNight: "Up late", greetName: "{part}, {name}",
    setupText: "To set up Stark, link it to your laptop once: in Stark on the laptop, open Settings, tap “Link my phone”, then scan the code.",
    setupScan: "Scan the laptop code", setupManual: "Or enter keys yourself",
    groupBrain: "Brain", rowMode: "Mode", rowOnline: "Online brain", rowLocal: "Offline brain",
    rowProfile: "Name and personality", rowVoice: "Voice", groupGeneral: "General", rowLanguage: "Language",
    rowData: "Chats and data", rowAbout: "About Stark",
    modeAuto: "Automatic", modeAutoHint: "Uses the stronger online brain, and switches to the one on your phone when you're offline.",
    modeOnline: "Online only", modeOnlineHint: "Stronger and faster.",
    modeLocal: "On this phone only", modeLocalHint: "Nothing leaves your phone. Slower and simpler.",
    keysHint: "Stark works out of the box through its own server, no key needed. The server keeps none of your chats, and they stay only on this phone. For a limit of your own, add your own free Groq key here.",
    keysScan: "Link to laptop (scan code)", keysScanHint: "In Stark on the laptop: Settings, Phone, Link my phone.",
    groqKey: "Groq key", geminiKey: "Gemini key", saveKeys: "Save keys", keysLocal: "Keys are stored only on your phone.",
    keySavedPh: "Saved. Paste a new key to replace it", groqPh: "Paste your Groq key", geminiPh: "Paste your Gemini key",
    localHint: "A small brain that downloads to your phone and works offline. Slower and simpler than the online one, but handy without internet.",
    localRemove: "Remove from phone",
    userName: "Your name (for greetings)", botName: "Assistant's name", personality: "Personality", save: "Save",
    voiceAr: "Arabic voice", voiceEn: "English voice", voiceHint: "Offline, it uses your phone's own voice.",
    wipeAll: "Delete all chats", dataCount: "{n} chats saved on this phone.",
    checkUpdate: "Check for updates",
    credits: "Built with open-source parts: Capacitor (MIT), wllama and llama.cpp (MIT), marked (MIT), DOMPurify (Apache 2.0 / MPL 2.0), highlight.js (BSD), jsQR (Apache 2.0), and the IBM Plex Sans Arabic and Reem Kufi fonts (OFL).",
    version: "Version {v}", browserSuffix: " (browser)",
    listening: "Listening… go ahead", thinking: "Thinking…", speaking: "Speaking…", end: "End",
    scanAim: "Point the camera at the code on the laptop screen", cancel: "Cancel",
    langAuto: "Phone language", langAr: "العربية", langEn: "English",
    memoryFull: "Storage is full: delete some old chats.", copied: "Copied.", copyFailed: "Couldn't copy.",
    chipAuto: "Auto", chipOnline: "Online", chipLocal: "On phone", chipOnPhone: " · on phone", chipOffline: " · offline",
    copy: "Copy", listen: "Listen", retry: "Retry", badgeLocal: "From the brain on your phone",
    image: "Image", imageSuffix: " (image)",
    today: "Today", yesterday: "Yesterday", last7: "Previous 7 days", last30: "Previous 30 days",
    noResults: "No results.", chatsHere: "Your chats will appear here.", chatDefault: "Chat",
    rename: "Rename", newNamePrompt: "New name:", deleteChat: "Delete chat", confirmDelete: "Delete \"{title}\"?",
    notDownloaded: "Not downloaded yet", downloadLocalFirst: "Download the on-phone brain first.",
    whoAnswers: "Who answers you?", sheetAutoHint: "The stronger online one, or the one on your phone when offline.",
    takePhoto: "Take a photo", fromAlbum: "Photo from album",
    localNoImages: "The on-phone brain can't see images. Try again when you're online.",
    loadingLocal: "Starting the on-phone brain… {p}%",
    offlineAnswered: "You're offline, so the brain on your phone answered",
    offlineHint: " If you download the on-phone brain in Settings, it can answer offline.",
    truncated: "The answer was long and got cut off. Type \"continue\" and I'll finish it.", errorPrefix: "Something went wrong: ",
    remove: "Remove", imageOpenFailed: "Couldn't open the image.", voiceNeedsNet: "Voice chat needs internet.",
    voiceLocal: "The brain on your phone is answering", cameraPermission: "Allow Stark to use the camera to scan the code.",
    notStarkCode: "That isn't a Stark code.", linked: "Linked to your laptop. Stark is ready.",
    localReady: "Downloaded and ready", localSize: "Downloads once ({size})", sizeGB: "{n} GB", sizeMB: "{n} MB",
    downloadNeedsNet: "Downloading needs internet.",
    confirmDownload: "Download \"{title} · {detail}\"? It's {size}. Wi-Fi is best.",
    downloading: "Downloading… keep the app open.", downloadingP: "Downloading… {p}%",
    downloadDone: "Done. The on-phone brain is ready.", localReadyShort: "The on-phone brain is ready.",
    downloadFailed: "The download didn't finish: ",
    keysOwn: "Your keys", keysServer: "Stark server", keysNone: "Not set up",
    updated: "Stark updated to {v} ✓", updateDownloading: "Downloading the update…",
    allowInstall: "Allow Stark to install its updates, then tap Download again.",
    updateReady: "Update {v} is ready.", updateAvailable: "A new version is available: {v}.",
    updateNow: "Update now", downloadNew: "Download the new version", updatesPhoneOnly: "Updates work in the phone app.",
    upToDate: "You're up to date ({v}).", newVersionTitle: "New Stark version: {v}",
    installAltStore: "Install with AltStore", installApk: "Download and install", later: "Later",
    updateCheckFailed: "Couldn't check right now. Try again later.",
    noKeyTyped: "You didn't enter a key.", keysSaved: "Keys saved.", saved: "Saved.",
    confirmRemoveLocal: "Remove the on-phone brain? You can download it again.", removed: "Removed.",
    confirmWipe: "Delete all chats from this phone? This can't be undone.", wiped: "Chats deleted.",
    noMic: "This device doesn't support the microphone.", micPermission: "Stark can't hear you: allow the microphone in Settings.",
    sttNeedsNet: "Voice typing needs internet.", sttOffline: "You're offline, so voice typing didn't work.",
    sttLimit: "The free voice limit is used up for now. Try again soon.", sttFailed: "Couldn't turn your voice into text.",
    ttsLimit: "The free voice limit is used up.", ttsFailed: "Groq's voice didn't work.", usePhoneVoice: " Using the phone's voice.",
    codeOnScreen: " The code is on the screen. ",
    nKey: "One of the keys is wrong. Check Settings.", nNet: "No internet right now. Check your connection and try again.",
    nNoKey: "No brain is available. Open Settings and add a Groq key, or download the on-phone brain.",
    nAll: "All brains are busy or out of free use right now. Try again in a minute.",
    mFast: "Fast", mFastNote: "Works on most phones.", mSmart: "Smarter", mSmartNote: "Understands better, but slower and needs a phone with enough memory.",
    lUnknown: "Unknown brain.", lBusy: "A brain is downloading right now.", lStopped: "The on-phone brain stopped: ",
    lFailed: "The on-phone brain couldn't answer ({code}).",
    lMissing: "The on-phone brain isn't downloaded. Get it in Settings, Offline brain.",
    lStartFailed: "Couldn't start the on-phone brain: ",
    rowSub: "Subscription", subFree: "Free", subPro: "Subscribed", rowSubFree: "Free · {used}/{limit}", rowSubPro: "Subscribed",
    subFreeDetail: "{n} messages a day", subProDetail: "{n} messages a day until {date}", subUsed: "{used} of {limit} used today",
    subHow: "How to subscribe",
    subPitch: "A monthly subscription opens {n} messages a day for 30 days. Pay the app's owner and they'll send you a code to enter here.",
    subPrice: "Price: {price}", subContact: "Contact to subscribe", subCode: "Subscription code", subRedeem: "Activate code",
    subOwnKey: "You're using your own Groq key, so Stark puts no limit on you.",
    subOffline: "Couldn't reach Stark's server right now.", subActivated: "Subscription active until {date} ✓",
    codeUnknown: "That code isn't valid.", codeExpired: "That code has expired.", codeUsed: "That code has been used on too many phones.",
    codeBad: "Type the code as you got it, like STARK-XXXX-XXXX-XXXX.", tryAgain: "Something went wrong. Try again.",
    nLimitFree: "You've used today's {n} free messages. Subscribe for {pro} a day, or come back tomorrow.",
    nLimitPro: "You've used today's {n} messages. They renew at midnight.",
    limitLocal: "Today's messages are used up, so the brain on your phone answered", subscribe: "Subscribe", leftFew: "{n} messages left today.",
    ownerOpen: "I'm the app's owner", ownerTitle: "Owner",
    ownerHint: "Make subscription codes to sell here. This needs the owner key, which is made on your phone and only goes to GitHub when you put it there.",
    ownerNew: "Create owner key", ownerPaste: "Or paste the owner key",
    ownerKeyHint: "Copy the key and add it in GitHub as a secret named STARK_OWNER_KEY, then wait for the build to finish. Don't share it with anyone.",
    ownerCopy: "Copy owner key", ownerMakeTitle: "Make a code", ownerMake: "Make a 30-day code",
    ownerMade: "Codes you made", ownerNotOwner: "The server didn't accept the owner key. Make sure it's the same one that's in GitHub.",
    ownerNotReady: "The server isn't ready to make codes yet.", ownerForget: "Remove owner key from this phone",
    confirmOwnerForget: "Remove the owner key from this phone?", ownerMadeToast: "Code made and copied ✓",
  };

  const DICT = { ar, en };
  let lang = "ar";

  /** "auto" follows the phone's language. */
  function resolve(pref, phoneLang) {
    if (pref === "ar" || pref === "en") return pref;
    return /^ar\b/i.test(phoneLang || "") ? "ar" : "en";
  }

  function t(key, vars) {
    let s = (DICT[lang] && DICT[lang][key]) ?? ar[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.split("{" + k + "}").join(String(v));
    return s;
  }

  /** Writes the words into the page: data-i18n (text), -ph (placeholder), -aria (label), -title (page title). */
  function apply(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    root.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    root.querySelectorAll("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
    root.querySelectorAll("[data-i18n-title]").forEach((el) => { el.dataset.title = t(el.dataset.i18nTitle); });
  }

  function setLang(pref, phoneLang) {
    lang = resolve(pref, phoneLang);
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
      apply(document);
    }
    return lang;
  }

  return { t, setLang, apply, resolve, get lang() { return lang; }, DICT };
})();
if (typeof window !== "undefined") window.I18n = I18n;
if (typeof module !== "undefined" && module.exports) module.exports = I18n;
