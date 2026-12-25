(() => {
      "use strict";
      const YEAR = 2027;
      const GOAL = 66795;
      const STORAGE_KEY = "money-saver-challenge-2027";
      const META_KEY = "money-saver-challenge-2027-meta";
      const AUTO_BACKUPS_KEY = "money-saver-challenge-2027-snapshots";
      const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const NEPALI_MONTHS = ["जनवरी", "फेब्रुअरी", "मार्च", "अप्रिल", "मे", "जुन", "जुलाई", "अगस्ट", "सेप्टेम्बर", "अक्टोबर", "नोभेम्बर", "डिसेम्बर"];
      const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
      const NEPALI_WEEKDAYS = ["आइत", "सोम", "मङ्गल", "बुध", "बिही", "शुक्र", "शनि"];
      const METHODS = ["Cash", "Bank", "eSewa", "Khalti"];
      const MILESTONE_VALUES = [5000, 10000, 25000, 50000, GOAL];
      let currency = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
      const byId = (id) => document.getElementById(id);
      const monthRoot = byId("months");
      const notice = byId("notice");
      let meta = loadMeta();
      let ledgerLoadWarning = "";
      let transactions = loadLedger();
      let savedRecords = buildDailyRecords(transactions);
      let activeFilter = "all";
      let selectionMode = false;
      let selectedDays = new Set();
      let suggestedDays = [];
      let pendingPaymentDay = null;

      function loadLedger() {
        try {
          const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
          if (Array.isArray(parsed?.transactions)) {
            const ids = new Set();
            if (!parsed.transactions.every((transaction) => {
              if (!isValidTransaction(transaction) || ids.has(transaction.id)) return false;
              ids.add(transaction.id);
              return true;
            })) throw new Error("Stored ledger is invalid.");
            return parsed.transactions.map((transaction) => ({ ...transaction }));
          }
          const legacyRecords = Array.isArray(parsed)
            ? parsed.map((day) => ({ day, savedAt: null, method: null }))
            : Array.isArray(parsed?.records)
              ? parsed.records
              : Array.isArray(parsed?.savedDays)
                ? parsed.savedDays.map((day) => ({ day, savedAt: null, method: null }))
                : [];
          const migrated = legacyRecords
            .filter((record) => record && Number.isInteger(record.day) && record.day >= 1 && record.day <= 365)
            .map((record, index) => ({
              id: `migrated-saving-${record.day}-${index}`,
              type: "challenge",
              day: record.day,
              amount: record.day,
              date: typeof record.savedAt === "string" && Number.isFinite(Date.parse(record.savedAt)) ? record.savedAt : new Date(YEAR, 0, record.day).toISOString(),
              method: METHODS.includes(record.method) ? record.method : null,
              note: "Migrated saved date"
            }));
          meta.withdrawals.forEach((withdrawal, index) => migrated.push({
            id: `migrated-withdrawal-${index}-${withdrawal.date}`,
            type: "withdrawal",
            amount: -withdrawal.amount,
            date: withdrawal.date,
            method: null,
            note: withdrawal.reason || "Migrated withdrawal"
          }));
          return migrated;
        } catch {
          try {
            const snapshots = JSON.parse(localStorage.getItem(AUTO_BACKUPS_KEY) || "[]");
            for (const snapshot of snapshots) {
              const recovered = JSON.parse(snapshot.data);
              if (Array.isArray(recovered.transactions) && recovered.transactions.every(isValidTransaction)) {
                ledgerLoadWarning = "The main ledger was damaged; data was recovered from an automatic snapshot.";
                return recovered.transactions;
              }
            }
          } catch { /* No valid automatic snapshot is available. */ }
          ledgerLoadWarning = "The saved ledger could not be read. Restore a backup before saving new entries.";
          return [];
        }
      }

      function isValidTransaction(transaction) {
        const baseValid = transaction && typeof transaction.id === "string" && transaction.id.length > 0
          && ["challenge", "catchup", "deposit", "withdrawal", "correction"].includes(transaction.type)
          && Number.isSafeInteger(transaction.amount) && transaction.amount !== 0
          && typeof transaction.date === "string" && Number.isFinite(Date.parse(transaction.date))
          && (transaction.day == null || (Number.isInteger(transaction.day) && transaction.day >= 1 && transaction.day <= 365))
          && (transaction.method == null || METHODS.includes(transaction.method))
          && (transaction.note == null || typeof transaction.note === "string");
        if (!baseValid) return false;
        if ((transaction.type === "challenge" || transaction.type === "catchup") && (!Number.isInteger(transaction.day) || transaction.amount < 1)) return false;
        if (transaction.type === "withdrawal" && transaction.amount >= 0) return false;
        if (transaction.type === "deposit" && transaction.amount <= 0) return false;
        return true;
      }

      function buildDailyRecords(ledger) {
        const amounts = new Map();
        ledger.forEach((transaction) => {
          if (!Number.isInteger(transaction.day)) return;
          if (transaction.type !== "challenge" && transaction.type !== "catchup" && !(transaction.type === "correction" && transaction.challengeImpact)) return;
          amounts.set(transaction.day, (amounts.get(transaction.day) || 0) + transaction.amount);
        });
        const records = new Map();
        amounts.forEach((amount, day) => {
          const entries = ledger.filter((transaction) => transaction.day === day && (transaction.type === "challenge" || transaction.type === "catchup" || transaction.challengeImpact));
          const latest = entries.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0];
          if (amount > 0) records.set(day, { amount, savedAt: latest?.date || null, method: latest?.method || null });
        });
        return records;
      }

      function loadMeta() {
        const defaults = { goalName: "", goalPrice: 0, withdrawals: [], moneyCheck: null, pinSalt: null, pinHash: null, language: "en", catchupPlan: [], lastBackupAt: null };
        try {
          const parsed = JSON.parse(localStorage.getItem(META_KEY) || "{}");
          return {
            ...defaults,
            goalName: typeof parsed.goalName === "string" ? parsed.goalName.slice(0, 60) : "",
            goalPrice: Number.isSafeInteger(parsed.goalPrice) && parsed.goalPrice > 0 ? parsed.goalPrice : 0,
            withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals.filter((item) => item
              && Number.isSafeInteger(item.amount) && item.amount > 0
              && typeof item.date === "string" && Number.isFinite(Date.parse(item.date)))
              .map((item) => ({ amount: item.amount, reason: typeof item.reason === "string" ? item.reason.slice(0, 100) : "", date: item.date })) : [],
            moneyCheck: Number.isSafeInteger(parsed.moneyCheck) && parsed.moneyCheck >= 0 ? parsed.moneyCheck : null,
            pinSalt: typeof parsed.pinSalt === "string" ? parsed.pinSalt : null,
            pinHash: typeof parsed.pinHash === "string" ? parsed.pinHash : null,
            language: parsed.language === "ne" ? "ne" : "en",
            lastBackupAt: typeof parsed.lastBackupAt === "string" && Number.isFinite(Date.parse(parsed.lastBackupAt)) ? parsed.lastBackupAt : null,
            catchupPlan: Array.isArray(parsed.catchupPlan) ? parsed.catchupPlan.filter((item) => item
              && Number.isInteger(item.futureDay) && item.futureDay >= 1 && item.futureDay <= 365
              && Array.isArray(item.allocations) && item.allocations.every((allocation) => allocation
                && Number.isInteger(allocation.day) && allocation.day >= 1 && allocation.day <= 365
                && Number.isSafeInteger(allocation.amount) && allocation.amount > 0)) : []
          };
        } catch {
          return defaults;
        }
      }

      function persistMeta() {
        try {
          localStorage.setItem(META_KEY, JSON.stringify(meta));
          return true;
        } catch {
          notice.textContent = "Could not save settings in this browser.";
          return false;
        }
      }

      function money(amount) {
        return `${meta.language === "ne" ? "रु" : "Rs"} ${currency.format(amount)}`;
      }

      const COPY = {
        en: {
          streak: (current, longest) => `Current: ${current} days · Longest: ${longest} days.`,
          pace: (expected, actual, status) => `By today: expected ${money(expected)} · saved ${money(actual)} · ${status}.`,
          ahead: (amount) => `Ahead by ${money(amount)}`,
          behind: (amount) => `Behind by ${money(amount)}`,
          missed: (count, total) => `${count} past unsaved ${count === 1 ? "date" : "dates"} · ${money(total)} total.`,
          noMissed: "No past unsaved dates · Rs 0.",
          week: (due, total) => `This week: ${money(due)} still due of ${money(total)}.`,
          month: (due, total) => `This month: ${money(due)} still due of ${money(total)}.`,
          year: (total, month, streak, missed) => `Total saved: ${money(total)} · Best month: ${month} · Longest streak: ${streak} days · Missed days: ${missed}.`,
          noYearSavings: "No savings yet",
          goalProgress: (name, balance, price, percent) => `${name}: ${money(balance)} of ${money(price)} (${percent.toFixed(1)}%).`,
          addGoal: "Add a name and price to track a goal.",
          balance: (balance, saved, withdrawn) => `Current balance: ${money(balance)} (ledger balance after deposits, corrections, and ${money(withdrawn)} withdrawals; challenge saved ${money(saved)}).`,
          checkPrompt: "Enter your actual balance to compare.",
          checkMatch: (balance) => `Matches recorded balance: ${money(balance)}.`,
          checkDiff: (amount, more, balance) => `${money(amount)} ${more ? "more" : "less"} than recorded balance (${money(balance)}).`,
          withdrawalHistory: (count, total) => `Withdrawal history · ${count} · ${money(total)}`,
          history: (count, total) => `History · ${count} ${count === 1 ? "date" : "dates"} · ${money(total)}`,
          savedAt: (date, method) => `Saved ${date} · ${method}`,
          oldSaved: "Date unavailable (older save)",
          noMethod: "Method not set",
          monthTotals: (saved, left) => `Saved ${money(saved)} · Left ${money(left)}`,
          noSavedDates: "No saved dates",
          noRemainingDates: "No remaining dates",
          catchupNone: "No past challenge savings are outstanding.",
          catchupDone: (missed, count, scheduled, dates) => `${money(missed)} outstanding across ${count} past dates · ${money(scheduled)} distributed across ${dates} future dates.`,
          catchupReady: (missed, count, dates, perDate) => `${money(missed)} outstanding across ${count} past dates · ${dates} future dates · about ${money(perDate)} extra per date.`,
          catchupNoFuture: "No future dates remain for a catch-up plan.",
          selectionDefault: "Turn on “Select dates”, then tap unsaved dates in the calendar.",
          selection: (count, total) => `${count} selected · ${money(total)} total.`,
          suggestion: (count, total, budget) => `${count} unsaved dates fit: ${money(total)} of ${money(budget)}.`,
          noFit: "No unsaved dates fit that amount.",
          unavailableToday: "Available during 2027",
          todaySaved: "Today's date is already saved",
          payToday: "Save today's challenge amount"
        },
        ne: {
          streak: (current, longest) => `अहिले: ${current} दिन · सबैभन्दा लामो: ${longest} दिन।`,
          pace: (expected, actual, status) => `आजसम्म: अपेक्षित ${money(expected)} · बचत ${money(actual)} · ${status}।`,
          ahead: (amount) => `${money(amount)} अगाडि`,
          behind: (amount) => `${money(amount)} पछाडि`,
          missed: (count, total) => `${count} छुटेका मिति · जम्मा ${money(total)}।`,
          noMissed: "छुटेका मिति छैनन् · रु ०।",
          week: (due, total) => `यो हप्ता: ${money(total)} मध्ये ${money(due)} बचत गर्न बाँकी।`,
          month: (due, total) => `यो महिना: ${money(total)} मध्ये ${money(due)} बचत गर्न बाँकी।`,
          year: (total, month, streak, missed) => `जम्मा बचत: ${money(total)} · उत्कृष्ट महिना: ${month} · लामो क्रम: ${streak} दिन · छुटेका दिन: ${missed}।`,
          noYearSavings: "अहिलेसम्म बचत छैन",
          goalProgress: (name, balance, price, percent) => `${name}: ${money(price)} मध्ये ${money(balance)} (${percent.toFixed(1)}%)।`,
          addGoal: "लक्ष्यका लागि नाम र मूल्य राख्नुहोस्।",
          balance: (balance, saved, withdrawn) => `हालको मौज्दात: ${money(balance)} (लेजरमा बचत ${money(saved)}, जम्मा, सच्याइ र झिकेको ${money(withdrawn)} रकम समावेश छ)।`,
          checkPrompt: "तुलना गर्न वास्तविक मौज्दात राख्नुहोस्।",
          checkMatch: (balance) => `दर्ता भएको मौज्दातसँग मिल्छ: ${money(balance)}।`,
          checkDiff: (amount, more, balance) => `दर्ता भएको मौज्दात (${money(balance)}) भन्दा ${money(amount)} ${more ? "बढी" : "कम"}।`,
          withdrawalHistory: (count, total) => `झिकेको रकम · ${count} पटक · ${money(total)}`,
          history: (count, total) => `इतिहास · ${count} मिति · ${money(total)}`,
          savedAt: (date, method) => `${date} मा बचत · ${method}`,
          oldSaved: "मिति उपलब्ध छैन (पुरानो बचत)",
          noMethod: "माध्यम राखिएको छैन",
          monthTotals: (saved, left) => `बचत ${money(saved)} · बाँकी ${money(left)}`,
          noSavedDates: "बचत भएका मिति छैनन्",
          noRemainingDates: "बाँकी मिति छैनन्",
          catchupNone: "विगतका बचत बाँकी छैनन्।",
          catchupDone: (missed, count, scheduled, dates) => `${count} विगतका मितिमा ${money(missed)} बाँकी · ${dates} भविष्यका मितिमा ${money(scheduled)} बाँडिएको।`,
          catchupReady: (missed, count, dates, perDate) => `${count} विगतका मितिमा ${money(missed)} बाँकी · ${dates} भविष्यका मिति · प्रति मिति थप करिब ${money(perDate)}।`,
          catchupNoFuture: "योजना बनाउन भविष्यका मिति बाँकी छैनन्।",
          selectionDefault: "‘दिन छान्नुहोस्’ थिचेर क्यालेन्डरबाट बाँकी मिति छान्नुहोस्।",
          selection: (count, total) => `${count} छानियो · जम्मा ${money(total)}।`,
          suggestion: (count, total, budget) => `${count} मिति मिल्छन्: ${money(budget)} मध्ये ${money(total)}।`,
          noFit: "त्यो रकममा मिल्ने बाँकी मिति छैन।",
          unavailableToday: "२०२७ मा उपलब्ध हुनेछ",
          todaySaved: "आजको मिति बचत भइसकेको छ",
          payToday: "आजको चुनौती रकम बचत गर्नुहोस्"
        }
      };

      function copy(key, ...args) {
        const value = COPY[meta.language][key];
        return typeof value === "function" ? value(...args) : value;
      }

      function monthNames() {
        return meta.language === "ne" ? NEPALI_MONTHS : MONTHS;
      }

      function applyLanguage() {
        const ne = meta.language === "ne";
        currency = new Intl.NumberFormat(ne ? "ne-NP" : "en-IN", { maximumFractionDigits: 0 });
        const text = ne ? {
          title: "३६५-दिने बचत चुनौती", goal: "वार्षिक लक्ष्य", saved: "बचत", remaining: "बाँकी रकम", done: "पूरा दिन", left: "बाँकी दिन",
          all: "सबै", filterSaved: "बचत भएको", filterRemaining: "बाँकी", payToday: "आज बचत", select: "दिन छान्नुहोस्", finish: "छनोट पूरा", method: "बचत माध्यम", themeDark: "डार्क मोड", themeLight: "लाइट मोड",
          backup: "ब्याकअप", restore: "पुनर्स्थापना", csv: "CSV निर्यात", reset: "सबै मेटाउनुहोस्", language: "भाषा", budget: "मसँग रु ___ छ", budgetLabel: "उपलब्ध रकम", suggest: "मिति सुझाउनुहोस्", applySuggest: "सुझाव बचत गर्नुहोस्", cancel: "रद्द", choose: "धेरै मिति छान्नुहोस्", saveSelected: "छानिएका मिति बचत", clear: "छनोट हटाउनुहोस्",
          pace: "अपेक्षित र वास्तविक", missed: "छुटेका दिन", catchup: "बचत पूर्ति योजना", methods: "माध्यमअनुसार बचत", milestones: "लक्ष्यहरू", streak: "बचत क्रम", plan: "यो हप्ता र महिनाको योजना", chart: "महिनाअनुसार बचत", yearSummary: "२०२७ को वार्षिक सारांश", savingsGoal: "बचत लक्ष्य", moneyCheck: "रकम जाँच", withdrawals: "झिकिएको रकम", ledgerAdjust: "जम्मा वा सच्याइएको रकम", privacy: "गोपनीयता PIN", history: "लेनदेन इतिहास",
          goalWhat: "केका लागि बचत गर्दै हुनुहुन्छ?", goalPrice: "मूल्य रु मा", saveGoal: "लक्ष्य बचत", actualBalance: "बैंक वा खुत्रुकेमा भएको वास्तविक रकम", compare: "तुलना", withdrawalAmount: "झिकेको रकम रु मा", reason: "कारण", recordWithdrawal: "झिकेको रकम दर्ता", setPin: "४ अङ्कको PIN राख्नुहोस्", pinOff: "PIN सुरक्षा बन्द छ।", pinOn: "PIN सुरक्षा चालु छ।", lockNow: "अहिले लक", removePin: "PIN हटाउनुहोस्", unlockTitle: "Money Saver लक गरिएको छ", enterPin: "आफ्नो ४ अङ्कको PIN राख्नुहोस्", unlock: "खोल्नुहोस्", footer: "बचत यही उपकरणमा रहन्छ। इन्टरनेट बिना पनि चल्छ।"
        } : {
          title: "365-Day Money Saving Challenge", goal: "YEAR GOAL", saved: "SAVED", remaining: "REMAINING", done: "DAYS DONE", left: "DAYS LEFT",
          all: "All", filterSaved: "Saved", filterRemaining: "Remaining", payToday: "Pay Today", select: "Select dates", finish: "Finish selection", method: "Saved via", themeDark: "Dark mode", themeLight: "Light mode",
          backup: "↓ Backup", restore: "↑ Restore", csv: "Export CSV", reset: "Reset all", language: "Language", budget: "I have Rs ___", budgetLabel: "Amount available", suggest: "Suggest dates", applySuggest: "Save suggestions", cancel: "Cancel", choose: "Choose dates together", saveSelected: "Save selected dates", clear: "Clear selection",
          pace: "Expected vs actual", missed: "Outstanding savings", catchup: "Catch-up planner", methods: "Saved by method", milestones: "Milestones", streak: "Saving streak", plan: "Plan for this week and month", chart: "Saved each month", yearSummary: "2027 year summary", savingsGoal: "Savings goal", moneyCheck: "Money check", withdrawals: "Withdrawals", ledgerAdjust: "Manual deposit or correction", privacy: "Privacy PIN", history: "Transaction ledger",
          goalWhat: "What are you saving for?", goalPrice: "Price in Rs", saveGoal: "Save goal", actualBalance: "Actual balance in your bank or piggy bank", compare: "Compare", withdrawalAmount: "Amount withdrawn in Rs", reason: "Reason", recordWithdrawal: "Record withdrawal", setPin: "Set a 4-digit PIN", pinOff: "PIN protection is off.", pinOn: "PIN protection is on.", lockNow: "Lock now", removePin: "Remove PIN", unlockTitle: "Money Saver is locked", enterPin: "Enter your 4-digit PIN", unlock: "Unlock", footer: "Savings stay on this device. Works offline; no network connection required."
        };
        document.documentElement.lang = ne ? "ne" : "en";
        document.title = ne ? text.title : `${text.title} | 2027`;
        document.querySelector(".brandline h1").textContent = text.title;
        const metricLabels = [text.goal, text.saved, text.remaining, meta.language === "ne" ? "पूरा मिति" : "DATES COMPLETE", meta.language === "ne" ? "बाँकी मिति" : "DATES OUTSTANDING"];
        document.querySelectorAll(".metric-label").forEach((label, index) => { label.textContent = metricLabels[index]; });
        document.querySelector('[data-filter="all"]').textContent = text.all;
        document.querySelector('[data-filter="saved"]').textContent = text.filterSaved;
        document.querySelector('[data-filter="remaining"]').textContent = text.filterRemaining;
        byId("payTodayButton").textContent = text.payToday;
        byId("selectModeButton").textContent = selectionMode ? text.finish : text.select;
        byId("themeButton").textContent = document.documentElement.dataset.theme === "dark" ? text.themeLight : text.themeDark;
        byId("backupButton").textContent = text.backup;
        byId("restoreButton").textContent = text.restore;
        byId("csvButton").textContent = text.csv;
        byId("resetButton").textContent = text.reset;
        byId("languageSelect").value = meta.language;
        byId("methodSelect").previousSibling.nodeValue = `${text.method} `;
        byId("languageSelect").parentElement.firstChild.nodeValue = `${text.language} `;
        byId("missedDetails").querySelector("summary").textContent = ne ? "विगतका छुटेका मिति देखाउनुहोस्" : "Show past unsaved dates";
        byId("historyDetails").querySelector("summary").textContent = text.history;
        byId("suggestionList").setAttribute("aria-label", ne ? "सुझाव गरिएका मिति" : "Suggested dates");
        byId("goalNameInput").placeholder = ne ? "फोन, यात्रा, आपतकालीन कोष" : "Phone, trip, emergency fund";
        byId("goalPriceInput").placeholder = ne ? "जस्तै ५०,०००" : "e.g. 50,000";
        byId("actualMoneyInput").placeholder = ne ? "रु रकम" : "Rs amount";
        byId("withdrawalReason").placeholder = ne ? "कारण ऐच्छिक" : "Optional reason";
        byId("withdrawalAmount").placeholder = ne ? "जस्तै ५००" : "e.g. 500";
        byId("adjustmentAmount").placeholder = ne ? "जस्तै ५०० वा -५०" : "e.g. 500 or -50";
        byId("paymentAmount").placeholder = ne ? "तिर्नुपर्ने रकम" : "Amount to pay";
        byId("paymentNote").placeholder = ne ? "ऐच्छिक टिप्पणी" : "Optional note";
        byId("unlockPin").placeholder = ne ? "४ अङ्क (0-9)" : "4 digits";
        byId("budgetInput").placeholder = ne ? "१,०००" : "1,000";
        const featureHeadings = [text.budget, text.choose, text.savingsGoal, text.moneyCheck, text.withdrawals, text.ledgerAdjust, text.privacy];
        document.querySelectorAll(".feature-panel h2").forEach((heading, index) => { heading.textContent = featureHeadings[index]; });
        const insightHeadings = [text.pace, text.missed, text.catchup, text.methods, text.milestones, text.streak, text.plan, text.chart, text.yearSummary];
        document.querySelectorAll(".insight-panel h2").forEach((heading, index) => { heading.textContent = insightHeadings[index]; });
        const labels = [
          ["budgetInput", text.budgetLabel], ["goalNameInput", text.goalWhat], ["goalPriceInput", text.goalPrice],
          ["actualMoneyInput", text.actualBalance], ["withdrawalAmount", text.withdrawalAmount], ["withdrawalReason", text.reason], ["pinInput", text.setPin], ["unlockPin", text.enterPin]
        ];
        labels.forEach(([id, value]) => { const label = document.querySelector(`label[for="${id}"]`); if (label) label.textContent = value; });
        byId("budgetForm").querySelector("button").textContent = text.suggest;
        byId("applySuggestions").textContent = text.applySuggest;
        byId("cancelSuggestions").textContent = text.cancel;
        byId("selectionSummary").textContent = selectionMode ? byId("selectionSummary").textContent : text.choose;
        byId("saveSelectedButton").textContent = text.saveSelected;
        byId("clearSelectionButton").textContent = text.clear;
        byId("goalForm").querySelector("button").textContent = text.saveGoal;
        byId("moneyCheckForm").querySelector("button").textContent = text.compare;
        byId("withdrawalForm").querySelector("button").textContent = text.recordWithdrawal;
        byId("adjustmentForm").querySelector("button").textContent = ne ? "लेजरमा थप्नुहोस्" : "Add ledger entry";
        const withdrawalMethodLabel = document.querySelector('label[for="withdrawalMethod"]');
        if (withdrawalMethodLabel) withdrawalMethodLabel.textContent = ne ? "माध्यम" : "Method";
        byId("adjustmentNote").placeholder = ne ? "ऐच्छिक टिप्पणी" : "Optional note";
        byId("paymentTitle").textContent = ne ? "बचत रकम दर्ता" : "Record savings";
        byId("paymentForm").querySelector("button[type=submit]").textContent = ne ? "भुक्तानी दर्ता" : "Record payment";
        byId("cancelPayment").textContent = text.cancel;
        byId("autoBackupSummary").textContent = ne ? "स्वचालित पुनःप्राप्ति प्रतिलिपि" : "Automatic recovery snapshots";
        byId("lockNowButton").textContent = text.lockNow;
        byId("removePinButton").textContent = text.removePin;
        byId("lockTitle").textContent = text.unlockTitle;
        byId("unlockForm").querySelector("label").textContent = text.enterPin;
        byId("unlockForm").querySelector("button").textContent = text.unlock;
        byId("pinStatus").textContent = meta.pinHash ? text.pinOn : text.pinOff;
        byId("pinNote").textContent = ne ? "PIN ले यो स्क्रिन मात्र लक गर्छ। उपकरणमा राखिएको डाटा गुप्ताङ्कित हुँदैन।" : "PIN locks this screen only. Your local data is not encrypted.";
        document.querySelector("footer").textContent = text.footer;
      }

      function dateForDay(dayOfYear) {
        return new Date(Date.UTC(YEAR, 0, dayOfYear));
      }

      function savedTotal() {
        return [...savedRecords.values()].reduce((total, record) => total + record.amount, 0);
      }

      function withdrawnTotal() {
        return transactions.filter((transaction) => transaction.type === "withdrawal").reduce((total, transaction) => total - transaction.amount, 0);
      }

      function currentBalance() {
        return transactions.reduce((total, transaction) => total + transaction.amount, 0);
      }

      function dailyPaid(day) {
        return savedRecords.get(day)?.amount || 0;
      }

      function dailyOutstanding(day) {
        return Math.max(0, day - dailyPaid(day));
      }

      function plannedCatchupFor(day) {
        return meta.catchupPlan.find((item) => item.futureDay === day) || { futureDay: day, allocations: [] };
      }

      function plannedCatchupAmount(day) {
        return plannedCatchupFor(day).allocations.reduce((total, item) => total + item.amount, 0);
      }

      function catchupStats() {
        const timeline = currentTimeline();
        const missedDays = Array.from({ length: timeline.pastThrough }, (_, index) => index + 1)
          .filter((day) => dailyOutstanding(day) > 0);
        const missedTotal = missedDays.reduce((total, day) => total + dailyOutstanding(day), 0);
        const futureCount = Math.max(0, 365 - timeline.pastThrough);
        const scheduled = meta.catchupPlan.reduce((total, item) => total + item.allocations.reduce((sum, allocation) => sum + allocation.amount, 0), 0);
        return { missedDays, missedTotal, futureCount, scheduled };
      }

      function createCatchupPlan() {
        const stats = catchupStats();
        if (!stats.missedTotal || !stats.futureCount) return false;
        const timeline = currentTimeline();
        const futureDays = Array.from({ length: stats.futureCount }, (_, index) => timeline.pastThrough + index + 1);
        let missedIndex = 0;
        let allocationLeft = dailyOutstanding(stats.missedDays[missedIndex]);
        const perDay = Math.floor(stats.missedTotal / futureDays.length);
        const remainder = stats.missedTotal % futureDays.length;
        meta.catchupPlan = futureDays.map((futureDay, index) => {
          const extra = perDay + (index < remainder ? 1 : 0);
          let toAssign = extra;
          const allocations = [];
          while (toAssign > 0 && missedIndex < stats.missedDays.length) {
            const amount = Math.min(toAssign, allocationLeft);
            allocations.push({ day: stats.missedDays[missedIndex], amount });
            toAssign -= amount;
            allocationLeft -= amount;
            if (allocationLeft === 0) {
              missedIndex += 1;
              allocationLeft = missedIndex < stats.missedDays.length ? dailyOutstanding(stats.missedDays[missedIndex]) : 0;
            }
          }
          return { futureDay, allocations };
        });
        persistMeta();
        renderExtraInsights();
        return true;
      }

      function streakStats() {
        let longest = 0;
        let run = 0;
        for (let day = 1; day <= 365; day += 1) {
          if (dailyOutstanding(day) === 0) {
            run += 1;
            longest = Math.max(longest, run);
          } else {
            run = 0;
          }
        }
        const timeline = currentTimeline();
        let cursor = timeline.today ?? timeline.expectedThrough;
        if (cursor && dailyOutstanding(cursor) > 0) cursor -= 1;
        let current = 0;
        while (cursor > 0 && dailyOutstanding(cursor) === 0) {
          current += 1;
          cursor -= 1;
        }
        return { current, longest };
      }

      function monthTotals() {
        const totals = Array(12).fill(0);
        savedRecords.forEach((record, day) => { totals[dateForDay(day).getUTCMonth()] += record.amount; });
        return totals;
      }

      function planTotals() {
        const now = new Date();
        if (now.getFullYear() !== YEAR) return { week: [0, 0], month: [0, 0] };
        const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
        const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        const totals = { week: [0, 0], month: [0, 0] };
        for (let day = 1; day <= 365; day += 1) {
          const date = dateForDay(day);
          const localDate = new Date(YEAR, date.getUTCMonth(), date.getUTCDate());
          const outstanding = dailyOutstanding(day);
          if (localDate >= monday && localDate <= sunday) {
            totals.week[0] += day;
            totals.week[1] += outstanding;
          }
          if (localDate >= monthStart && localDate <= monthEnd) {
            totals.month[0] += day;
            totals.month[1] += outstanding;
          }
        }
        return totals;
      }

      function currentTimeline() {
        const now = new Date();
        const year = now.getFullYear();
        if (year < YEAR) return { expectedThrough: 0, pastThrough: 0, today: null };
        if (year > YEAR) return { expectedThrough: 365, pastThrough: 365, today: null };
        const ordinal = Math.floor((Date.UTC(YEAR, now.getMonth(), now.getDate()) - Date.UTC(YEAR, 0, 1)) / 86400000) + 1;
        return { expectedThrough: ordinal, pastThrough: ordinal - 1, today: ordinal };
      }

      function persist() {
        try {
          const previous = localStorage.getItem(STORAGE_KEY);
          if (previous) {
            try {
              const parsed = JSON.parse(previous);
              if (Array.isArray(parsed.transactions) && parsed.transactions.every(isValidTransaction)) {
                const snapshots = JSON.parse(localStorage.getItem(AUTO_BACKUPS_KEY) || "[]");
                snapshots.unshift({ savedAt: new Date().toISOString(), data: previous });
                localStorage.setItem(AUTO_BACKUPS_KEY, JSON.stringify(snapshots.slice(0, 5)));
              }
            } catch { /* Ignore a corrupt prior copy; the new valid state will replace it. */ }
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 3, transactions }));
          meta.withdrawals = [];
          persistMeta();
          notice.textContent = "Saved on this device.";
        } catch {
          notice.textContent = "Could not save in this browser. Use Backup to keep a copy.";
        }
      }

      function addTransaction(type, amount, details = {}) {
        const transaction = makeTransaction(type, amount, details);
        transactions.push(transaction);
        savedRecords = buildDailyRecords(transactions);
        persist();
        render();
        return transaction;
      }

      function makeTransaction(type, amount, details = {}) {
        const transaction = {
          id: globalThis.crypto?.randomUUID?.() || `txn-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type,
          amount,
          date: new Date().toISOString(),
          method: METHODS.includes(details.method) ? details.method : null,
          note: typeof details.note === "string" ? details.note.trim().slice(0, 120) : ""
        };
        if (Number.isInteger(details.day)) transaction.day = details.day;
        if (details.challengeImpact) transaction.challengeImpact = true;
        return transaction;
      }

      function recordChallengePayment(day, amount, details = {}) {
        const outstanding = dailyOutstanding(day);
        const plan = plannedCatchupFor(day);
        const catchupCapacity = plan.allocations.reduce((total, item) => total + item.amount, 0);
        if (!Number.isSafeInteger(amount) || amount < 1 || amount > outstanding + catchupCapacity) return false;
        const before = savedTotal();
        const regularAmount = Math.min(outstanding, amount);
        const extraAmount = amount - regularAmount;
        const date = new Date().toISOString();
        if (regularAmount > 0) transactions.push(makeTransaction("challenge", regularAmount, { ...details, day, date }));
        let allocationBudget = extraAmount;
        plan.allocations = plan.allocations.flatMap((allocation) => {
          if (!allocationBudget) return [allocation];
          const amountToApply = Math.min(allocationBudget, allocation.amount);
          transactions.push(makeTransaction("catchup", amountToApply, { ...details, day: allocation.day, date, note: details.note || `Catch-up paid on challenge day ${day}` }));
          allocationBudget -= amountToApply;
          const remaining = allocation.amount - amountToApply;
          return remaining ? [{ ...allocation, amount: remaining }] : [];
        });
        meta.catchupPlan = meta.catchupPlan.filter((item) => item.allocations.length);
        savedRecords = buildDailyRecords(transactions);
        if (!extraAmount && day <= currentTimeline().pastThrough && meta.catchupPlan.length) {
          if (catchupStats().missedTotal) createCatchupPlan();
          else meta.catchupPlan = [];
        }
        persistMeta();
        persist();
        render();
        const reached = MILESTONE_VALUES.find((value) => before < value && savedTotal() >= value);
        notice.textContent = reached
          ? `${meta.language === "ne" ? "लक्ष्य पूरा भयो" : "Milestone reached"}: ${money(reached)}!`
          : `${meta.language === "ne" ? "बचत दर्ता भयो" : "Payment recorded"} · ${money(amount)}.`;
        return true;
      }

      function saveDays(days) {
        const pending = [...new Set(days)].filter((day) => Number.isInteger(day) && day >= 1 && day <= 365)
          .map((day) => [day, dailyOutstanding(day)]).filter(([, amount]) => amount > 0);
        if (!pending.length) return 0;
        if (meta.catchupPlan.length) meta.catchupPlan = [];
        const before = savedTotal();
        const date = new Date().toISOString();
        const method = METHODS.includes(byId("methodSelect").value) ? byId("methodSelect").value : null;
        pending.forEach(([day, amount]) => transactions.push({
          id: globalThis.crypto?.randomUUID?.() || `txn-${Date.now()}-${day}-${Math.random().toString(16).slice(2)}`,
          type: "challenge", day, amount, date, method, note: ""
        }));
        savedRecords = buildDailyRecords(transactions);
        persist();
        render();
        const amount = savedTotal() - before;
        notice.textContent = `${meta.language === "ne" ? "बचत दर्ता भयो" : "Payments recorded"} · ${money(amount)}.`;
        return pending.length;
      }

      function openPaymentDialog(day) {
        const outstanding = dailyOutstanding(day);
        const catchup = plannedCatchupAmount(day);
        if (!outstanding && !catchup) return;
        pendingPaymentDay = day;
        const date = dateForDay(day);
        byId("paymentTitle").textContent = meta.language === "ne" ? "बचत रकम दर्ता" : "Record savings";
        byId("paymentDetail").textContent = `${date.getUTCDate()} ${monthNames()[date.getUTCMonth()]} ${YEAR} · ${meta.language === "ne" ? "बाँकी" : "Outstanding"} ${money(outstanding)}${catchup ? ` · ${meta.language === "ne" ? "पछिल्लो बचत" : "Catch-up"} ${money(catchup)}` : ""}`;
        byId("paymentAmount").max = outstanding + catchup;
        byId("paymentAmount").value = outstanding + catchup;
        byId("paymentMethod").value = byId("methodSelect").value;
        byId("paymentNote").value = "";
        byId("paymentDialog").showModal();
        byId("paymentAmount").focus();
      }

      function renderSummary() {
        const total = savedTotal();
        let completed = 0;
        let outstanding = 0;
        for (let day = 1; day <= 365; day += 1) {
          if (dailyOutstanding(day) === 0) completed += 1;
          else outstanding += 1;
        }
        const percent = Math.min(100, total / GOAL * 100);
        byId("savedValue").textContent = money(total);
        byId("remainingValue").textContent = money(Math.max(0, GOAL - total));
        byId("daysValue").textContent = currency.format(completed);
        byId("daysLeftValue").textContent = currency.format(outstanding);
        byId("progressBar").value = percent;
        byId("progressText").textContent = `${percent.toFixed(1)}%`;
      }

      function renderInsights() {
        const timeline = currentTimeline();
        const expected = timeline.expectedThrough * (timeline.expectedThrough + 1) / 2;
        const actual = savedTotal();
        const difference = actual - expected;
        const pace = difference > 0 ? copy("ahead", difference) : difference < 0 ? copy("behind", -difference) : (meta.language === "ne" ? "ठीक" : "On track");
        byId("paceSummary").textContent = copy("pace", expected, actual, pace);

        const missed = [...Array(365)].map((_, index) => index + 1)
          .filter((day) => day <= timeline.pastThrough && dailyOutstanding(day) > 0);
        const missedTotal = missed.reduce((sum, day) => sum + day, 0);
        byId("missedSummary").textContent = missed.length ? copy("missed", missed.length, missedTotal) : copy("noMissed");
        byId("missedDetails").hidden = missed.length === 0;
        byId("missedList").replaceChildren(...missed.map((day) => {
          const date = dateForDay(day);
          const item = document.createElement("li");
          item.textContent = `${date.getUTCDate()} ${monthNames()[date.getUTCMonth()]} · ${money(dailyOutstanding(day))} outstanding`;
          return item;
        }));

        const totals = new Map([...METHODS, "Unassigned"].map((method) => [method, 0]));
        transactions.forEach((transaction) => {
          const method = transaction.method || "Unassigned";
          totals.set(method, totals.get(method) + transaction.amount);
        });
        byId("methodTotals").replaceChildren(...totals.entries().map(([method, total]) => {
          const item = document.createElement("li");
          const label = document.createElement("span");
          const amount = document.createElement("strong");
          label.textContent = method;
          amount.textContent = money(total);
          item.append(label, amount);
          return item;
        }));

        byId("milestones").replaceChildren(...MILESTONE_VALUES.map((value) => {
          const item = document.createElement("div");
          item.className = `milestone${actual >= value ? " reached" : ""}`;
          item.innerHTML = `${money(value)}<span class="milestone-mark">${actual >= value ? "Reached" : "Not yet"}</span>`;
          return item;
        }));
      }

      function renderCatchup() {
        const stats = catchupStats();
        const scheduledDates = meta.catchupPlan.filter((item) => item.allocations.length).length;
        if (stats.scheduled) {
          byId("catchupSummary").textContent = COPY[meta.language].catchupDone(stats.missedTotal, stats.missedDays.length, stats.scheduled, scheduledDates);
          byId("catchupButton").textContent = meta.language === "ne" ? "योजना फेरि बनाउनुहोस्" : "Rebuild catch-up plan";
        } else if (stats.missedTotal && stats.futureCount) {
          byId("catchupSummary").textContent = COPY[meta.language].catchupReady(stats.missedTotal, stats.missedDays.length, stats.futureCount, Math.ceil(stats.missedTotal / stats.futureCount));
          byId("catchupButton").textContent = meta.language === "ne" ? "पूर्ति योजना बनाउनुहोस्" : "Plan catch-up";
        } else {
          byId("catchupSummary").textContent = stats.missedTotal ? COPY[meta.language].catchupNoFuture : COPY[meta.language].catchupNone;
          byId("catchupButton").textContent = meta.language === "ne" ? "पूर्ति योजना बनाउनुहोस्" : "Plan catch-up";
        }
        byId("catchupButton").disabled = !stats.missedTotal || !stats.futureCount;
      }

      function renderExtraInsights() {
        const streak = streakStats();
        byId("streakSummary").textContent = copy("streak", streak.current, streak.longest);
        const plan = planTotals();
        byId("weekPlan").textContent = copy("week", plan.week[1], plan.week[0]);
        byId("monthPlan").textContent = copy("month", plan.month[1], plan.month[0]);
        renderCatchup();

        const totals = monthTotals();
        const max = Math.max(...totals, 1);
        const names = meta.language === "ne"
          ? NEPALI_MONTHS
          : MONTHS;
        byId("monthlyChart").replaceChildren(...totals.map((total, index) => {
          const row = document.createElement("div");
          row.className = "chart-row";
          row.setAttribute("aria-label", `${names[index]}: ${money(total)}`);
          const label = document.createElement("span");
          label.className = "chart-label";
          label.textContent = names[index];
          const track = document.createElement("span");
          track.className = "chart-track";
          const bar = document.createElement("span");
          bar.className = "chart-bar";
          bar.style.width = `${total / max * 100}%`;
          track.append(bar);
          const value = document.createElement("strong");
          value.className = "chart-value";
          value.textContent = money(total);
          row.append(label, track, value);
          return row;
        }));

        const today = new Date();
        const isYearEnd = today.getFullYear() > YEAR || (today.getFullYear() === YEAR && today.getMonth() === 11 && today.getDate() === 31);
        const summaryPanel = byId("yearSummaryPanel");
        summaryPanel.hidden = !isYearEnd;
        if (isYearEnd) {
          const best = Math.max(...totals);
          const bestIndex = totals.indexOf(best);
          const bestMonth = best > 0 ? `${monthNames()[bestIndex]} (${money(best)})` : copy("noYearSavings");
          const missedCount = Array.from({ length: 365 }, (_, index) => index + 1).filter((day) => dailyOutstanding(day) > 0).length;
          byId("yearSummary").textContent = copy("year", savedTotal(), bestMonth, streak.longest, missedCount);
        }
      }

      function renderFinancialTools() {
        const balance = currentBalance();
        if (meta.goalPrice) {
          const percent = Math.max(0, balance / meta.goalPrice * 100);
          byId("goalProgress").textContent = copy("goalProgress", meta.goalName || (meta.language === "ne" ? "बचत लक्ष्य" : "Savings goal"), balance, meta.goalPrice, percent);
          byId("goalProgressBar").value = Math.min(100, percent);
        } else {
          byId("goalProgress").textContent = copy("addGoal");
          byId("goalProgressBar").value = 0;
        }
        byId("currentBalance").textContent = copy("balance", balance, savedTotal(), withdrawnTotal());
        if (meta.moneyCheck === null) {
          byId("moneyCheckResult").textContent = copy("checkPrompt");
        } else {
          const difference = meta.moneyCheck - balance;
          byId("moneyCheckResult").textContent = difference === 0
            ? copy("checkMatch", balance)
            : copy("checkDiff", Math.abs(difference), difference > 0, balance);
        }
        byId("withdrawalAmount").max = Math.max(0, balance);
        const hasPin = Boolean(meta.pinHash && meta.pinSalt);
        byId("pinStatus").textContent = hasPin ? (meta.language === "ne" ? "PIN सुरक्षा चालु छ।" : "PIN protection is on.") : (meta.language === "ne" ? "PIN सुरक्षा बन्द छ।" : "PIN protection is off.");
        byId("lockNowButton").disabled = !hasPin;
        byId("removePinButton").disabled = !hasPin;
      }

      function renderSelection() {
        const total = [...selectedDays].reduce((sum, day) => sum + dailyOutstanding(day), 0);
        byId("selectionSummary").textContent = selectionMode
          ? copy("selection", selectedDays.size, total)
          : copy("selectionDefault");
        byId("saveSelectedButton").disabled = selectedDays.size === 0;
        byId("clearSelectionButton").hidden = selectedDays.size === 0;
      }

      function renderHistory() {
        const entries = [...transactions].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
        byId("historySummary").textContent = `${meta.language === "ne" ? "लेनदेन" : "Transaction ledger"} · ${entries.length} · ${money(currentBalance())}`;
        byId("ledgerBalance").textContent = copy("balance", currentBalance(), savedTotal(), withdrawnTotal());
        byId("historyList").replaceChildren(...entries.map((transaction) => {
          const item = document.createElement("li");
          const label = transaction.type === "challenge" || transaction.type === "catchup"
            ? `${meta.language === "ne" ? "दैनिक बचत" : "Challenge saving"} · ${transaction.day} ${monthNames()[dateForDay(transaction.day).getUTCMonth()]}`
            : transaction.type === "withdrawal" ? (meta.language === "ne" ? "झिकिएको रकम" : "Withdrawal")
              : transaction.type === "deposit" ? (meta.language === "ne" ? "जम्मा" : "Manual deposit")
                : (meta.language === "ne" ? "सच्याइएको" : "Correction / reversal");
          const heading = document.createElement("strong");
          heading.textContent = `${transaction.amount > 0 ? "+" : "−"}${money(Math.abs(transaction.amount))}`;
          const date = new Date(transaction.date).toLocaleString(meta.language === "ne" ? "ne-NP" : undefined, { dateStyle: "medium", timeStyle: "short" });
          const details = document.createElement("span");
          details.textContent = `${date} · ${label}${transaction.method ? ` · ${transaction.method}` : ""}${transaction.note ? ` · ${transaction.note}` : ""}`;
          item.append(heading, document.createElement("br"), details);
          return item;
        }));
      }

      function renderMonths() {
        const todayOrdinal = currentTimeline().today;
        const localizedMonths = monthNames();
        const localizedWeekdays = meta.language === "ne" ? NEPALI_WEEKDAYS : WEEKDAYS;
        const fragments = document.createDocumentFragment();
        let ordinal = 0;

        localizedMonths.forEach((monthName, monthIndex) => {
          const firstWeekday = new Date(Date.UTC(YEAR, monthIndex, 1)).getUTCDay();
          const daysInMonth = new Date(Date.UTC(YEAR, monthIndex + 1, 0)).getUTCDate();
          const monthDays = [];
          for (let day = 1; day <= daysInMonth; day += 1) {
            ordinal += 1;
            monthDays.push({ date: day, ordinal, amount: ordinal });
          }
          const monthSaved = monthDays.reduce((sum, day) => sum + dailyPaid(day.ordinal), 0);
          const monthRemaining = monthDays.reduce((sum, day) => sum + dailyOutstanding(day.ordinal), 0);
          const month = document.createElement("article");
          month.className = "month";
          month.innerHTML = `<header class="month-head"><h2>${monthName}</h2><div class="month-totals">${copy("monthTotals", monthSaved, monthRemaining)}</div></header>`;
          const calendar = document.createElement("div");
          calendar.className = "calendar";
          calendar.setAttribute("role", "group");
          calendar.setAttribute("aria-label", `${monthName} ${YEAR}`);
          localizedWeekdays.forEach((weekday) => {
            const label = document.createElement("span");
            label.className = "weekday";
            label.textContent = weekday;
            label.setAttribute("aria-hidden", "true");
            calendar.append(label);
          });
          for (let blank = 0; blank < firstWeekday; blank += 1) {
            const spacer = document.createElement("span");
            spacer.className = "empty";
            spacer.setAttribute("aria-hidden", "true");
            calendar.append(spacer);
          }
          monthDays.forEach((item) => {
            const paid = dailyPaid(item.ordinal);
            const outstanding = dailyOutstanding(item.ordinal);
            const catchup = plannedCatchupAmount(item.ordinal);
            const isSaved = outstanding === 0;
            const isPartial = paid > 0 && outstanding > 0;
            const isSelected = selectedDays.has(item.ordinal);
            const matchesFilter = activeFilter === "all" || (activeFilter === "saved" ? paid > 0 : outstanding > 0);
            if (!matchesFilter) {
              const spacer = document.createElement("span");
              spacer.className = "empty";
              spacer.setAttribute("aria-hidden", "true");
              calendar.append(spacer);
              return;
            }
            const button = document.createElement("button");
            button.type = "button";
            button.className = `day${isSaved ? " saved" : ""}${isPartial ? " partial" : ""}${isSelected ? " selected" : ""}${item.ordinal === todayOrdinal ? " today" : ""}`;
            button.dataset.day = String(item.ordinal);
            button.setAttribute("aria-pressed", String(selectionMode ? isSelected : isSaved));
            button.setAttribute("aria-label", `${item.date} ${monthName} ${YEAR}, target ${money(item.amount)}, paid ${money(paid)}, outstanding ${money(outstanding)}${catchup ? `, catch-up planned ${money(catchup)}` : ""}${isSaved ? (meta.language === "ne" ? ", पूरा" : ", complete") : isPartial ? (meta.language === "ne" ? ", आंशिक" : ", partially saved") : (meta.language === "ne" ? ", बाँकी" : ", remaining")}${isSelected ? (meta.language === "ne" ? ", छानिएको" : ", selected") : ""}`);
            button.innerHTML = `<span class="day-number">${String(item.date).padStart(2, "0")}</span><span class="day-amount">${meta.language === "ne" ? "रु" : "Rs"} ${currency.format(item.amount)}</span>${isPartial ? `<span class="day-paid">${meta.language === "ne" ? "बचत" : "Paid"} ${currency.format(paid)}</span>` : catchup ? `<span class="day-paid">+${currency.format(catchup)} ${meta.language === "ne" ? "पूरक" : "catch-up"}</span>` : ""}${isSaved ? '<span class="tick" aria-hidden="true">✓</span>' : ""}`;
            calendar.append(button);
          });
          if (!calendar.querySelector(".day")) {
            const emptyMessage = document.createElement("span");
            emptyMessage.className = "no-days";
            emptyMessage.textContent = activeFilter === "saved" ? copy("noSavedDates") : copy("noRemainingDates");
            calendar.append(emptyMessage);
          }
          month.append(calendar);
          fragments.append(month);
        });
        monthRoot.replaceChildren(fragments);
      }

      function render() {
        renderSummary();
        renderInsights();
        renderExtraInsights();
        renderFinancialTools();
        renderSelection();
        renderHistory();
        renderBackupStatus();
        updateTodayButton();
        renderMonths();
      }

      function renderBackupStatus() {
        let snapshots = [];
        try { snapshots = JSON.parse(localStorage.getItem(AUTO_BACKUPS_KEY) || "[]"); } catch { snapshots = []; }
        byId("autoBackupSummary").textContent = `Automatic recovery snapshots · ${snapshots.length}`;
        byId("autoBackupList").replaceChildren(...snapshots.map((snapshot, index) => {
          const item = document.createElement("li");
          const button = document.createElement("button");
          button.type = "button";
          button.className = "action";
          button.textContent = `Restore snapshot ${index + 1} · ${new Date(snapshot.savedAt).toLocaleString()}`;
          button.addEventListener("click", () => restoreSnapshot(snapshot));
          item.append(button);
          return item;
        }));
        const lastBackup = meta.lastBackupAt ? Date.parse(meta.lastBackupAt) : 0;
        byId("backupReminder").textContent = !lastBackup || Date.now() - lastBackup > 14 * 86400000
          ? "Download a backup to keep a copy outside this browser. Automatic snapshots stay on this device."
          : `Last downloaded backup: ${new Date(lastBackup).toLocaleString()}. Automatic snapshots stay on this device.`;
      }

      function updateTodayButton() {
        const todayOrdinal = currentTimeline().today;
        const savedToday = todayOrdinal !== null && dailyOutstanding(todayOrdinal) === 0 && plannedCatchupAmount(todayOrdinal) === 0;
        const button = byId("payTodayButton");
        button.disabled = todayOrdinal === null || savedToday;
        button.textContent = savedToday ? (meta.language === "ne" ? "आज बचत भयो" : "Today paid") : (meta.language === "ne" ? "आज बचत" : "Pay Today");
        button.title = todayOrdinal === null ? copy("unavailableToday") : savedToday ? copy("todaySaved") : copy("payToday");
      }

      monthRoot.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-day]");
        if (!button) return;
        const day = Number(button.dataset.day);
        if (selectionMode) {
          if (dailyOutstanding(day) === 0) {
            notice.textContent = meta.language === "ne" ? "यो मिति पूरा भइसकेको छ।" : "That date is already complete.";
            return;
          }
          if (selectedDays.has(day)) selectedDays.delete(day);
          else selectedDays.add(day);
          renderSelection();
          renderMonths();
          return;
        }
        if (dailyOutstanding(day) === 0 && plannedCatchupAmount(day) === 0) {
          const date = dateForDay(day);
          const label = `${date.getUTCDate()} ${monthNames()[date.getUTCMonth()]}`;
          if (!window.confirm(`Undo saved status for ${label} (${money(day)})?`)) return;
          if (meta.catchupPlan.length) meta.catchupPlan = [];
          addTransaction("correction", -dailyPaid(day), { day, challengeImpact: true, note: "Challenge payment reversal" });
          return;
        }
        openPaymentDialog(day);
      });

      byId("payTodayButton").addEventListener("click", () => {
        const today = currentTimeline().today;
        if (today === null) return;
        if (dailyOutstanding(today) === 0 && plannedCatchupAmount(today) === 0) {
          notice.textContent = "Today's date is already saved.";
          return;
        }
        openPaymentDialog(today);
      });

      byId("catchupButton").addEventListener("click", () => {
        const stats = catchupStats();
        if (!stats.missedTotal || !stats.futureCount) return;
        if (stats.scheduled && !window.confirm("Replace the current catch-up distribution?")) return;
        if (createCatchupPlan()) {
          notice.textContent = "Catch-up amount distributed across future challenge dates. Record each payment when you make it.";
        }
      });

      byId("paymentForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const amount = Number(byId("paymentAmount").value);
        const maxPayment = pendingPaymentDay === null ? 0 : dailyOutstanding(pendingPaymentDay) + plannedCatchupAmount(pendingPaymentDay);
        if (pendingPaymentDay === null || !Number.isSafeInteger(amount) || amount < 1 || amount > maxPayment) {
          notice.textContent = `Enter an amount from Rs 1 to ${money(maxPayment)}.`;
          return;
        }
        const method = byId("paymentMethod").value;
        if (METHODS.includes(method)) byId("methodSelect").value = method;
        recordChallengePayment(pendingPaymentDay, amount, { method, note: byId("paymentNote").value });
        pendingPaymentDay = null;
        byId("paymentDialog").close();
      });

      byId("cancelPayment").addEventListener("click", () => {
        pendingPaymentDay = null;
        byId("paymentDialog").close();
      });

      byId("selectModeButton").addEventListener("click", (event) => {
        selectionMode = !selectionMode;
        selectedDays.clear();
        event.currentTarget.setAttribute("aria-pressed", String(selectionMode));
        event.currentTarget.textContent = selectionMode ? "Finish selection" : "Select dates";
        renderSelection();
        renderMonths();
      });

      byId("clearSelectionButton").addEventListener("click", () => {
        selectedDays.clear();
        renderSelection();
        renderMonths();
      });

      byId("saveSelectedButton").addEventListener("click", () => {
        const days = [...selectedDays];
        const total = days.reduce((sum, day) => sum + dailyOutstanding(day), 0);
        if (!days.length || !window.confirm(`Save ${days.length} dates totaling ${money(total)}?`)) return;
        saveDays(days);
        selectedDays.clear();
        renderSelection();
        renderMonths();
      });

      byId("budgetForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const budget = Number(byId("budgetInput").value);
        if (!Number.isSafeInteger(budget) || budget < 1) {
          notice.textContent = "Enter a whole amount greater than Rs 0.";
          return;
        }
        let remaining = budget;
        suggestedDays = [];
        for (let day = 365; day >= 1; day -= 1) {
          const outstanding = dailyOutstanding(day);
          if (outstanding > 0 && outstanding <= remaining) {
            suggestedDays.push(day);
            remaining -= outstanding;
          }
        }
        const total = suggestedDays.reduce((sum, day) => sum + dailyOutstanding(day), 0);
        byId("suggestionSummary").textContent = suggestedDays.length
          ? `${suggestedDays.length} unsaved dates fit: ${money(total)} of ${money(budget)}.`
          : "No unsaved dates fit that amount.";
        byId("suggestionList").replaceChildren(...suggestedDays.map((day) => {
          const date = dateForDay(day);
          const item = document.createElement("li");
          item.textContent = `${date.getUTCDate()} ${monthNames()[date.getUTCMonth()]} · ${money(dailyOutstanding(day))}`;
          return item;
        }));
        byId("applySuggestions").disabled = suggestedDays.length === 0;
        byId("suggestionPanel").hidden = false;
      });

      byId("applySuggestions").addEventListener("click", () => {
        if (!suggestedDays.length) return;
        const total = suggestedDays.reduce((sum, day) => sum + dailyOutstanding(day), 0);
        if (!window.confirm(`Save ${suggestedDays.length} suggested dates totaling ${money(total)}?`)) return;
        saveDays(suggestedDays);
        suggestedDays = [];
        byId("suggestionPanel").hidden = true;
      });

      byId("cancelSuggestions").addEventListener("click", () => {
        suggestedDays = [];
        byId("suggestionPanel").hidden = true;
      });

      byId("goalForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const price = Number(byId("goalPriceInput").value);
        if (!Number.isSafeInteger(price) || price < 1) {
          notice.textContent = "Enter a whole-number price greater than Rs 0.";
          return;
        }
        meta.goalName = byId("goalNameInput").value.trim().slice(0, 60);
        meta.goalPrice = price;
        persistMeta();
        renderFinancialTools();
        notice.textContent = "Savings goal updated.";
      });

      byId("moneyCheckForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const amount = Number(byId("actualMoneyInput").value);
        if (!Number.isSafeInteger(amount) || amount < 0) {
          notice.textContent = "Enter a whole-number balance of Rs 0 or more.";
          return;
        }
        meta.moneyCheck = amount;
        persistMeta();
        renderFinancialTools();
      });

      byId("withdrawalForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const amount = Number(byId("withdrawalAmount").value);
        if (!Number.isSafeInteger(amount) || amount < 1 || amount > Math.max(0, currentBalance())) {
          notice.textContent = `Enter a withdrawal from Rs 1 to ${money(Math.max(0, currentBalance()))}.`;
          return;
        }
        addTransaction("withdrawal", -amount, { method: byId("withdrawalMethod").value, note: byId("withdrawalReason").value });
        event.currentTarget.reset();
        notice.textContent = `Withdrawal of ${money(amount)} recorded.`;
      });

      byId("adjustmentForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const type = byId("adjustmentType").value;
        const amount = Number(byId("adjustmentAmount").value);
        if (!Number.isSafeInteger(amount) || amount === 0 || (type === "deposit" && amount < 0)) {
          notice.textContent = type === "deposit" ? "Enter a positive whole-number deposit." : "Enter a non-zero whole-number correction.";
          return;
        }
        if (type === "correction" && !window.confirm(`Record a ${amount > 0 ? "credit" : "debit"} correction of ${money(Math.abs(amount))}?`)) return;
        addTransaction(type, amount, { method: byId("adjustmentMethod").value, note: byId("adjustmentNote").value });
        event.currentTarget.reset();
        notice.textContent = `${type === "deposit" ? "Deposit" : "Correction"} recorded.`;
      });

      async function hashPin(pin, salt) {
        const bytes = new TextEncoder().encode(`${salt}:${pin}`);
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      }

      function lockApp() {
        if (!meta.pinHash || !meta.pinSalt) return;
        byId("appShell").inert = true;
        byId("lockScreen").hidden = false;
        byId("unlockPin").value = "";
        byId("lockError").textContent = "";
        byId("unlockPin").focus();
      }

      function unlockApp() {
        byId("lockScreen").hidden = true;
        byId("appShell").inert = false;
      }

      byId("pinForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const pin = byId("pinInput").value;
        if (!/^[0-9]{4}$/.test(pin)) {
          notice.textContent = "PIN must be exactly 4 digits.";
          return;
        }
        if (!globalThis.crypto?.subtle) {
          notice.textContent = "This browser does not support secure PIN storage.";
          return;
        }
        try {
          const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
          meta.pinSalt = salt;
          meta.pinHash = await hashPin(pin, salt);
          persistMeta();
          byId("pinInput").value = "";
          renderFinancialTools();
          notice.textContent = "PIN set. Use Lock now to protect this screen.";
        } catch {
          notice.textContent = "Could not set a PIN in this browser.";
        }
      });

      byId("unlockForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        try {
          if (await hashPin(byId("unlockPin").value, meta.pinSalt) === meta.pinHash) {
            unlockApp();
          } else {
            byId("unlockPin").value = "";
            byId("lockError").textContent = "Incorrect PIN. Try again.";
          }
        } catch {
          byId("lockError").textContent = "Could not verify the PIN in this browser.";
        }
      });

      byId("lockNowButton").addEventListener("click", lockApp);
      byId("removePinButton").addEventListener("click", () => {
        if (!meta.pinHash || !window.confirm("Remove PIN protection?")) return;
        meta.pinHash = null;
        meta.pinSalt = null;
        persistMeta();
        renderFinancialTools();
        notice.textContent = "PIN protection removed.";
      });

      function csvCell(value) {
        let text = String(value ?? "");
        if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
        return `"${text.replaceAll('"', '""')}"`;
      }

      byId("csvButton").addEventListener("click", () => {
        const rows = [["id", "type", "challenge day", "amount (Rs)", "recorded at", "method", "note"]];
        [...transactions].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).forEach((transaction) => {
          rows.push([transaction.id, transaction.type, transaction.day ?? "", transaction.amount, transaction.date, transaction.method || "", transaction.note || ""]);
        });
        const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "money-saving-challenge-2027.csv";
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        notice.textContent = "CSV exported.";
      });

      function applyTheme(isDark) {
        document.documentElement.dataset.theme = isDark ? "dark" : "light";
        byId("themeButton").textContent = isDark ? "Light mode" : "Dark mode";
        byId("themeButton").setAttribute("aria-pressed", String(isDark));
        try { localStorage.setItem("money-saver-theme", isDark ? "dark" : "light"); } catch { /* Storage can be disabled by the browser. */ }
      }

      byId("themeButton").addEventListener("click", () => {
        applyTheme(document.documentElement.dataset.theme !== "dark");
        applyLanguage();
      });
      let savedTheme = "light";
      try { savedTheme = localStorage.getItem("money-saver-theme") || "light"; } catch { /* Keep the default theme. */ }
      applyTheme(savedTheme === "dark");
      byId("languageSelect").addEventListener("change", (event) => {
        meta.language = event.target.value === "ne" ? "ne" : "en";
        persistMeta();
        applyLanguage();
        render();
      });
      applyLanguage();

      document.querySelectorAll(".filter").forEach((button) => {
        button.addEventListener("click", () => {
          activeFilter = button.dataset.filter;
          document.querySelectorAll(".filter").forEach((filterButton) => {
            filterButton.setAttribute("aria-pressed", String(filterButton === button));
          });
          renderMonths();
        });
      });

      byId("backupButton").addEventListener("click", () => {
        const records = [...savedRecords.entries()].sort(([dayA], [dayB]) => dayA - dayB).map(([day, record]) => ({ day, ...record }));
        const withdrawals = transactions.filter((transaction) => transaction.type === "withdrawal").map((transaction) => ({ amount: -transaction.amount, reason: transaction.note || "", date: transaction.date }));
        const settings = { goalName: meta.goalName, goalPrice: meta.goalPrice, withdrawals, moneyCheck: meta.moneyCheck, language: meta.language, catchupPlan: meta.catchupPlan };
        const backup = { app: "365-day-money-saving-challenge", year: YEAR, version: 3, savedDays: records.map((record) => record.day), records, transactions, settings };
        meta.lastBackupAt = new Date().toISOString();
        persistMeta();
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "money-saving-challenge-2027-backup.json";
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        renderBackupStatus();
        notice.textContent = "Backup downloaded.";
      });

      byId("restoreButton").addEventListener("click", () => byId("restoreInput").click());

      function backupTransactions(data) {
        const validDay = (day) => Number.isInteger(day) && day >= 1 && day <= 365;
        if (Array.isArray(data?.transactions)) {
          const ids = new Set();
          const valid = data.transactions.every((transaction) => {
            if (!isValidTransaction(transaction) || ids.has(transaction.id)) return false;
            ids.add(transaction.id);
            return (transaction.type !== "challenge" && transaction.type !== "catchup") || validDay(transaction.day);
          });
          if (!valid) throw new Error("Backup contains invalid or duplicate transactions.");
          return data.transactions.map((transaction) => ({ ...transaction }));
        }

        const legacyRecords = Array.isArray(data?.records)
          ? data.records
          : Array.isArray(data?.savedDays) && data.savedDays.every(validDay)
            ? data.savedDays.map((day) => ({ day }))
            : null;
        if (!legacyRecords || !legacyRecords.every((record) => record && validDay(record.day)
          && (record.savedAt == null || (typeof record.savedAt === "string" && Number.isFinite(Date.parse(record.savedAt))))
          && (record.method == null || METHODS.includes(record.method)))) {
          throw new Error("This is not a valid 2027 challenge backup.");
        }
        const migrated = legacyRecords.map((record, index) => ({
          id: `restore-saving-${record.day}-${index}`,
          type: "challenge",
          day: record.day,
          amount: Number.isSafeInteger(record.amount) && record.amount > 0 ? Math.min(record.amount, 1000000000) : record.day,
          date: record.savedAt || new Date(YEAR, 0, record.day).toISOString(),
          method: METHODS.includes(record.method) ? record.method : null,
          note: "Imported saved date"
        }));
        const withdrawals = data.settings?.withdrawals;
        if (withdrawals != null && (!Array.isArray(withdrawals) || !withdrawals.every((item) => item
          && Number.isSafeInteger(item.amount) && item.amount > 0
          && typeof item.date === "string" && Number.isFinite(Date.parse(item.date))))) {
          throw new Error("Backup contains invalid withdrawal records.");
        }
        (withdrawals || []).forEach((item, index) => migrated.push({
          id: `restore-withdrawal-${index}-${item.date}`,
          type: "withdrawal",
          amount: -item.amount,
          date: item.date,
          method: null,
          note: typeof item.reason === "string" ? item.reason.slice(0, 120) : "Imported withdrawal"
        }));
        return migrated;
      }

      function validateBackupSettings(settings) {
        if (!settings) return true;
        return typeof settings.goalName === "string"
          && (settings.goalPrice === 0 || (Number.isSafeInteger(settings.goalPrice) && settings.goalPrice > 0))
          && (settings.moneyCheck == null || (Number.isSafeInteger(settings.moneyCheck) && settings.moneyCheck >= 0))
          && (settings.language === "en" || settings.language === "ne")
          && (settings.withdrawals == null || (Array.isArray(settings.withdrawals) && settings.withdrawals.every((item) => item
            && Number.isSafeInteger(item.amount) && item.amount > 0
            && typeof item.date === "string" && Number.isFinite(Date.parse(item.date)))))
          && (settings.catchupPlan == null || (Array.isArray(settings.catchupPlan) && settings.catchupPlan.every((item) => item
            && Number.isInteger(item.futureDay) && item.futureDay >= 1 && item.futureDay <= 365
            && Array.isArray(item.allocations) && item.allocations.every((allocation) => allocation
              && Number.isInteger(allocation.day) && allocation.day >= 1 && allocation.day <= 365
              && Number.isSafeInteger(allocation.amount) && allocation.amount > 0))));
      }

      function applyBackupSettings(settings) {
        if (!settings) return;
        meta.goalName = settings.goalName.slice(0, 60);
        meta.goalPrice = settings.goalPrice;
        meta.moneyCheck = settings.moneyCheck ?? null;
        meta.language = settings.language;
        meta.catchupPlan = Array.isArray(settings.catchupPlan) ? settings.catchupPlan : [];
        meta.withdrawals = [];
        persistMeta();
        applyLanguage();
        byId("goalNameInput").value = meta.goalName;
        byId("goalPriceInput").value = meta.goalPrice || "";
        byId("actualMoneyInput").value = meta.moneyCheck ?? "";
      }

      function restoreLedger(nextTransactions, settings, prompt = "Restore this backup? It will replace your current ledger and settings.") {
        if (!window.confirm(prompt)) return false;
        transactions = nextTransactions;
        savedRecords = buildDailyRecords(transactions);
        applyBackupSettings(settings);
        persist();
        render();
        notice.textContent = "Backup restored.";
        return true;
      }

      function restoreSnapshot(snapshot) {
        try {
          const data = JSON.parse(snapshot.data);
          if (!Array.isArray(data.transactions) || !data.transactions.every(isValidTransaction)) throw new Error("Snapshot is damaged.");
          restoreLedger(data.transactions, null, "Restore this automatic snapshot? It will replace current ledger entries.");
        } catch (error) {
          notice.textContent = error.message || "Could not restore this snapshot.";
        }
      }

      byId("restoreInput").addEventListener("change", async (event) => {
        const file = event.target.files[0];
        if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          if (!data || data.year !== YEAR || !validateBackupSettings(data.settings)) throw new Error("This is not a valid 2027 challenge backup.");
          const imported = backupTransactions(data);
          restoreLedger(imported, data.settings);
        } catch (error) {
          notice.textContent = error instanceof SyntaxError ? "Could not read that backup file." : error.message;
        } finally {
          event.target.value = "";
        }
      });

      byId("resetButton").addEventListener("click", () => {
        if (!transactions.length) {
          notice.textContent = "There are no saved dates to reset.";
          return;
        }
        if (!window.confirm("Clear all ledger transactions? Goals, language, and PIN settings will be kept.")) return;
        transactions = [];
        savedRecords = new Map();
        selectedDays.clear();
        meta.withdrawals = [];
        meta.moneyCheck = null;
        meta.catchupPlan = [];
        persistMeta();
        persist();
        render();
        notice.textContent = "All saved dates have been reset.";
      });

      byId("goalNameInput").value = meta.goalName;
      byId("goalPriceInput").value = meta.goalPrice || "";
      byId("actualMoneyInput").value = meta.moneyCheck ?? "";
      render();
      if (ledgerLoadWarning.includes("recovered")) persist();
      if (ledgerLoadWarning) notice.textContent = ledgerLoadWarning;
      if (meta.pinHash && meta.pinSalt) lockApp();
    })();
