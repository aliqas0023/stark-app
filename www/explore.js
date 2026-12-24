"use strict";

/* Explore: ready things to try with Stark, grouped like a discovery page, plus the day's news to ask about.
   how: "send" asks at once, "fill" puts the words in the box for the person to finish, "file" picks a file first. */
const Explore = (() => {
  const AR = {
    quick: [
      { icon: "🎧", label: "موجز اليوم", text: "عطيني موجز اليوم: مواعيدي والطقس وأهم الأخبار، بشكل مختصر.", how: "send" },
      { icon: "📄", label: "لخّص ملف", text: "لخّص هذا الملف واشرحه بأبسط طريقة، وحطه بملف PDF مرتب ومريح للعين.", how: "file" },
      { icon: "🎨", label: "ارسم صورة", text: "ارسم ", how: "fill" },
      { icon: "🧮", label: "حل مسألة", text: "حل هالمسألة خطوة بخطوة وتأكد من الجواب: ", how: "fill" },
      { icon: "🔎", label: "بحث عميق", text: "بحث عميق", how: "deep" },
      { icon: "✨", label: "المهارات", text: "المهارات", how: "skills" },
      { icon: "⏰", label: "يشتغل لوحده", text: "يشتغل لوحده", how: "tasks" },
    ],
    groups: [
      { icon: "📚", title: "الدراسة", items: [
        { text: "اشرحلي التكامل بالتجزئة بأمثلة بسيطة", how: "send" },
        { text: "سويلي جدول مراجعة لامتحان بعد أسبوع، ساعتين باليوم", how: "send" },
        { text: "سويلي 10 أسئلة اختبار مع الحلول عن ", how: "fill" },
        { text: "اشرحلي هالموضوع كأني بالسادس الإعدادي: ", how: "fill" } ] },
      { icon: "📄", title: "الملفات", items: [
        { text: "حل كل الأسئلة اللي بهذا الملف بملف PDF مرتب", how: "file" },
        { text: "سويلي جدول Excel لمصاريف الشهر بمعادلات تجمع كل شي", how: "send" },
        { text: "سويلي عرض PowerPoint من 6 شرائح عن ", how: "fill" },
        { text: "حوّل ملاحظاتي لملف Word مرتب: ", how: "fill" } ] },
      { icon: "🎨", title: "الصور", items: [
        { text: "ارسم غروب على دجلة بأسلوب لوحة زيتية", how: "send" },
        { text: "ارسم شعار بسيط وحديث لـ ", how: "fill" },
        { text: "ارسم غلاف حلو لدفتر محاضرات الهندسة", how: "send" } ] },
      { icon: "💻", title: "البرمجة والتطبيقات", items: [
        { text: "سويلي لعبة ثعبان أشغلها هنا بالتطبيق", how: "send" },
        { text: "سويلي آلة حاسبة علمية حلوة أشغلها هنا", how: "send" },
        { text: "صلّحلي هالكود واشرحلي الغلط: ", how: "fill" } ] },
      { icon: "✍️", title: "الكتابة", items: [
        { text: "اكتبلي إيميل رسمي للدكتور أطلب بي تأجيل امتحان", how: "send" },
        { text: "صحّحلي هالنص وخليه أوضح: ", how: "fill" },
        { text: "اكتبلي بوست انستغرام قصير وحلو عن ", how: "fill" } ] },
      { icon: "🗓️", title: "يومك", items: [
        { text: "شنو عندي اليوم؟", how: "send" },
        { text: "ذكّرني باچر الساعة 8 الصبح أراجع", how: "send" },
        { text: "تذكّر إني ", how: "fill" },
        { text: "شنو آخر الأخبار المهمة اليوم؟", how: "send" } ] },
    ],
    topics: [
      { label: "بلدك", country: true },
      { label: "التقنية", query: "تكنولوجيا" },
      { label: "العلوم", query: "علوم اكتشاف" },
      { label: "الرياضة", query: "رياضة" },
      { label: "الاقتصاد", query: "اقتصاد" },
    ],
  };

  const EN = {
    quick: [
      { icon: "🎧", label: "Today's brief", text: "Give me today's brief: my schedule, the weather and the top news, short.", how: "send" },
      { icon: "📄", label: "Summarise a file", text: "Summarise this file, explain it simply, and put it in a tidy, easy-to-read PDF.", how: "file" },
      { icon: "🎨", label: "Draw a picture", text: "Draw ", how: "fill" },
      { icon: "🧮", label: "Solve a problem", text: "Solve this step by step and check the answer: ", how: "fill" },
      { icon: "🔎", label: "Deep research", text: "Deep research", how: "deep" },
      { icon: "✨", label: "Skills", text: "Skills", how: "skills" },
      { icon: "⏰", label: "Scheduled tasks", text: "Scheduled tasks", how: "tasks" },
    ],
    groups: [
      { icon: "📚", title: "Study", items: [
        { text: "Explain integration by parts with simple examples", how: "send" },
        { text: "Make me a revision plan for an exam in a week, two hours a day", how: "send" },
        { text: "Make 10 quiz questions with answers about ", how: "fill" },
        { text: "Explain this like I'm in high school: ", how: "fill" } ] },
      { icon: "📄", title: "Files", items: [
        { text: "Solve every question in this file in a tidy PDF", how: "file" },
        { text: "Make me an Excel sheet for this month's spending, with totals", how: "send" },
        { text: "Make a 6-slide PowerPoint about ", how: "fill" },
        { text: "Turn my notes into a tidy Word file: ", how: "fill" } ] },
      { icon: "🎨", title: "Pictures", items: [
        { text: "Draw a sunset over the Tigris as an oil painting", how: "send" },
        { text: "Draw a simple, modern logo for ", how: "fill" },
        { text: "Draw a nice cover for my engineering lecture notes", how: "send" } ] },
      { icon: "💻", title: "Code & apps", items: [
        { text: "Make me a snake game I can play here in the app", how: "send" },
        { text: "Make me a nice scientific calculator I can use here", how: "send" },
        { text: "Fix this code and explain the mistake: ", how: "fill" } ] },
      { icon: "✍️", title: "Writing", items: [
        { text: "Write a formal email to my professor asking to postpone an exam", how: "send" },
        { text: "Correct this text and make it clearer: ", how: "fill" },
        { text: "Write a short, catchy Instagram post about ", how: "fill" } ] },
      { icon: "🗓️", title: "Your day", items: [
        { text: "What do I have today?", how: "send" },
        { text: "Remind me tomorrow at 8 am to revise", how: "send" },
        { text: "Remember that I ", how: "fill" },
        { text: "What are today's important news?", how: "send" } ] },
    ],
    topics: [
      { label: "Your country", country: true },
      { label: "Tech", query: "technology" },
      { label: "Science", query: "science discovery" },
      { label: "Sport", query: "sport" },
      { label: "Business", query: "economy" },
    ],
  };

  const ideas = (lang) => (lang === "en" ? EN : AR);

  /** A headline turned into a question Stark answers (it searches the web for the story). */
  function explainNews(n, lang) {
    return lang === "en"
      ? `Explain this news simply, with the background I need: "${n.title}"${n.source ? ` (${n.source})` : ""}`
      : `اشرحلي هالخبر بشكل مبسط ويه الخلفية اللي أحتاجها: «${n.title}»${n.source ? ` (${n.source})` : ""}`;
  }

  return { ideas, explainNews };
})();
if (typeof window !== "undefined") window.Explore = Explore;
if (typeof module !== "undefined" && module.exports) module.exports = Explore;
