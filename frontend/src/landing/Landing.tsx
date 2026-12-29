import { Fragment, useEffect, useRef, useState, useReducer } from "react";
import {
  initial,
  simulate,
  summary,
  price,
  names,
  labels,
  channels,
  weekly,
  sliderData,
  journey,
  hoursSaved,
} from "./demo";
import "./landing.css";
const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const money = (n: number) => currency.format(n);
const illustrations = [
  <g>
    <path fill="#d1bdff" d="M7 4h26v32H7z" />
    <path d="M8 9h24M8 31h24" />
    <path fill="#6b9948" d="M15 25Q9 15 26 13Q29 25 15 25Z" />
    <path d="M13 28l9-10" />
  </g>,
  <g>
    <path fill="#fff8da" d="M12 4h16v5l4 7v20H8V16l4-7Z" />
    <path fill="#7ec4e8" d="M8 16h24v14H8zM12 4h16v6H12z" />
    <path fill="white" d="M20 18q-9 10 0 10t0-10Z" />
  </g>,
  <g>
    <rect x="4" y="8" width="32" height="24" rx="3" fill="#f68955" />
    <circle fill="#ffda77" cx="20" cy="20" r="10" />
    <path d="M16 17h2m5 2h2m-7 5h2" />
  </g>,
];
export default function Landing() {
  const [language, setLanguage] = useState(0);
  const t = (s: string) => s.split("|")[language] ?? s.split("|")[0];
  const [state, dispatch] = useReducer(simulate, undefined, initial);
  const { paid, closed, cart, method, expenses } = state;
  const { amounts, stock, sales, profit, total } = summary(state);
  const data = [...weekly, sales],
    low = stock.findIndex((v) => v <= 5);
  const [paused, setPaused] = useState(false);
  const [step, setStep] = useState(0);
  const steps = useRef<HTMLDivElement>(null);
  const [values, setValues] = useState<number[]>(() =>
    sliderData.map((row) => row[3]),
  );
  useEffect(() => {
    document.documentElement.lang = ["en-IN", "hi", "gu"][language];
  }, [language]);
  useEffect(() => {
    const scroll = () => {
      if (innerWidth < 800 || !steps.current) return;
      const { top, height } = steps.current.getBoundingClientRect();
      const progress = (innerHeight * 0.54 - top) / height;
      if (progress >= 0 && progress < 1)
        setStep(Math.floor(progress * journey.length));
    };
    window.addEventListener("scroll", scroll, { passive: true });
    if (location.hash)
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    return () => window.removeEventListener("scroll", scroll);
  }, []);
  return (
    <div className={paused ? "paused" : undefined}>
      <header>
        <a className="logo" href="#">
          <svg
            width="40"
            height="40"
            viewBox="0 0 40 40"
            fill="#c6f293"
            stroke="#322139"
            strokeWidth="2.2"
            strokeLinejoin="round"
          >
            <path d="M5 17v19h30V17" fill="#d9ccff" />
            <path d="M6 5h28l4 11q0 9-9 4-5 5-9 0-5 5-9 0-9 5-9-4Z" />
            <path d="M15 36V26h10v10M12 15l2-9m12 0 2 9M20 6v9" />
          </svg>
          BizFlow
        </a>
        <nav>
          <a href="#day">{t("Shop tour|दुकान का टूर|દુકાનની મુલાકાત")}</a>
          <a href="#time">{t("Time calculator|समय कैलकुलेटर|સમય કેલ્ક્યુલેટર")}</a>
          <a href="#faq">{t("FAQs|सवाल|પ્રશ્નો")}</a>
        </nav>
        <div className="right">
          <select
            aria-label="Language / भाषा / ભાષા"
            value={language}
            onChange={(e) => setLanguage(e.target.selectedIndex)}
          >
            <option value={0}>English</option>
            <option value={1}>हिन्दी</option>
            <option value={2}>ગુજરાતી</option>
          </select>
          <a className="signin" href="/dashboard">
            {t("Sign in|लॉग इन|લૉગ ઇન")}
          </a>
          <a className="pill" href="/dashboard?register=1">
            {t("Get started|शुरू करें|શરૂ કરો")} ↗
          </a>
        </div>
      </header>
      <div className="hero">
        <svg
          className="waves"
          viewBox="0 0 1440 820"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {Array.from({ length: 36 }, (_, i) => (
            <path
              key={i}
              fill="none"
              stroke={i < 18 ? "#cefa90" : "#c3b7ff"}
              strokeOpacity=".17"
              strokeWidth=".8"
              d={[
                "M 0",
                920 + i * 5,
                "C 650",
                790 + i * 8,
                "810",
                640 - i * 14,
                "1050",
                310 + i * 5,
                "S 1400",
                280 - i * 7,
                "1600",
                90 + i * 6,
              ].join(" ")}
            />
          ))}
        </svg>
        <main>
          <article>
            <div className="label">
              {t(
                "Made for Indian shopkeepers|भारतीय दुकानदारों के लिए|ભારતીય દુકાનદારો માટે",
              )}
            </div>
            <h1>
              {t("Your shop,|आपकी दुकान,|તમારી દુકાન,")}
              <br />
              <em>{t("in one flow.|एक ही जगह।|એક જ જગ્યાએ.")}</em>
            </h1>
            <p>
              {t(
                "Bill customers, track stock and manage Udhaar. Try a cash or UPI sale and watch your totals change.|बिल बनाएँ, स्टॉक देखें और उधार संभालें। डेमो में बिक्री करके आँकड़े बदलते देखें।|બિલ બનાવો, સ્ટોક જુઓ અને ઉધાર સંભાળો. ડેમોમાં વેચાણ કરીને આંકડા બદલાતા જુઓ.",
              )}
            </p>
            <div className="actions">
              <a
                className="pill orange"
                href="#counter"
                onClick={() =>
                  document
                    .querySelector<HTMLButtonElement>(".plus:not(:disabled)")
                    ?.focus()
                }
              >
                {t("Try the counter|बिल बनाएँ|બિલ બનાવો")} ↗
              </a>
              <a href="#dashboard">
                {t("View dashboard|डैशबोर्ड देखें|ડૅશબોર્ડ જુઓ")} ↓
              </a>
            </div>
            <p className="fine">
              {t("Sample data only|नमूना डेटा|નમૂનાના આંકડા")}　·　
              <button onClick={() => dispatch({ type: "reset" })}>
                {t("Reset demo|रीसेट करें|ફરી શરૂ કરો")}
              </button>
            </p>
          </article>
          <div className="shop" id="counter">
            <div className="awning" aria-hidden="true">
              <i></i>
              <i></i>
              <i></i>
              <i></i>
              <i></i>
              <i></i>
              <i></i>
              <i></i>
              <i></i>
              <i></i>
              <i></i>
            </div>
            <div className="receipt">
              <div className="line">
                <h3>{t("Corner Mart|अपनी दुकान|આપણી દુકાન")}</h3>
                <small>{t("Demo bill|डेमो बिल|ડેમો બિલ")}</small>
              </div>
              <hr />
              <div id="items">
                {names.map((name, i) => (
                  <div className="item" key={name}>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 40 40"
                      stroke="#322139"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                    >
                      {illustrations[i]}
                    </svg>
                    <div>
                      {t(name)}
                      <small>
                        {money(price[i])} × {cart[i]}
                      </small>
                    </div>
                    <div className="qty">
                      {([-1, 1] as const).map((delta) => (
                        <Fragment key={delta}>
                          {delta === 1 && <span>{cart[i]}</span>}
                          <button
                            aria-label={t(name) + (delta === 1 ? " +" : " −")}
                            className={delta === 1 ? "plus" : undefined}
                            disabled={
                              paid ||
                              closed ||
                              (delta === 1 ? cart[i] >= stock[i] : !cart[i])
                            }
                            onClick={() =>
                              dispatch({ type: "change", index: i, delta })
                            }
                          >
                            {delta === 1 ? "+" : "−"}
                          </button>
                        </Fragment>
                      ))}
                    </div>
                    <b>{money(price[i] * cart[i])}</b>
                  </div>
                ))}
              </div>
              <hr />
              <div className="line total">
                <span>{t("Total|कुल|કુલ")}</span>
                <output id="total">{money(total)}</output>
              </div>
              <div className="tenders">
                {channels.map((v, index) => (
                  <button
                    key={v}
                    disabled={closed || paid}
                    aria-pressed={method === index}
                    onClick={() => dispatch({ type: "method", index })}
                  >
                    {t(v)}
                  </button>
                ))}
              </div>
              <button
                className="pill pay"
                id="pay"
                disabled={!closed && !paid && !total}
                onClick={() => dispatch({ type: closed ? "reset" : "pay" })}
              >
                {closed
                  ? t("Start new day|नया दिन शुरू करें|નવો દિવસ શરૂ કરો")
                  : paid
                    ? t("New bill|नया बिल|નવું બિલ")
                    : t("Record sale|बिक्री दर्ज करें|વેચાણ નોંધો") +
                      " · " +
                      money(total)}{" "}
                →
              </button>
            </div>
            <div className="floater">
              <svg viewBox="0 0 40 40">
                <circle fill="#bdabf6" cx="20" cy="20" r="20" />
                <path
                  d="M27 12L13 26M13 14V26H25"
                  stroke="#352263"
                  strokeWidth="2.5"
                  fill="none"
                />
              </svg>
              <div>
                {t("UPI received|UPI से प्राप्त|UPIથી મળેલ")}
                <strong id="upiTotal">{money(amounts[1])}</strong>
              </div>
            </div>
            <div className="drawer floater">
              <svg viewBox="0 0 40 40">
                <circle fill="#143d30" cx="20" cy="20" r="20" />
                <g fill="none" stroke="#cdf99c" strokeWidth="1.7">
                  <rect x="9" y="13" width="22" height="14" rx="3" />
                  <circle cx="20" cy="20" r="4" />
                  <path d="M12 20h2m12 0h2" />
                </g>
              </svg>
              <div>
                {t("Cash drawer|गल्ला|ગલ્લો")}
                <strong id="cashTotal">{money(amounts[0])}</strong>
              </div>
            </div>
            {paid && !closed && (
              <a id="effect" href="#dashboard">
                {t("See impact|असर देखें|અસર જુઓ")} ↓
              </a>
            )}
            <div className="hint" role="status">
              {closed
                ? t("Day closed|दिन बंद|દિવસ બંધ")
                : paid
                  ? "✓ " + t(channels[method]) + " + " + money(total)
                  : t("No real payments|कोई असली भुगतान नहीं|કોઈ સાચી ચુકવણી નહીં")}
            </div>
          </div>
        </main>
        <button className="motion" onClick={() => setPaused(!paused)}>
          {t(
            paused
              ? "Resume motion|गति शुरू करें|ગતિ શરૂ કરો"
              : "Pause motion|गति रोकें|ગતિ રોકો",
          )}
        </button>
      </div>
      <section id="dashboard" className="wrap">
        <div className="kicker">01　/　{t("Live demo|लाइव डेमो|લાઇવ ડેમો")}</div>
        <div className="spread">
          <h2>{t("Where did the money go?|पैसे कहाँ गए?|પૈસા ક્યાં ગયા?")}</h2>
          <button
            className="outline"
            onClick={() => dispatch({ type: "reset" })}
          >
            ↺ {t("Reset demo|डेमो रीसेट करें|ડેમો ફરી શરૂ કરો")}
          </button>
        </div>
        <p>
          {t(
            "Make a sale above, then try an expense or a return. These figures change with your actions.|ऊपर बिक्री करें, फिर खर्च या वापसी आज़माएँ। आँकड़े आपके साथ बदलेंगे।|ઉપર વેચાણ કરો, પછી ખર્ચ કે વળતર અજમાવો. આંકડા તમારી સાથે બદલાશે.",
          )}
        </p>
        <div className="board">
          <div id="stats">
            {labels.map((v, i) => (
              <div key={v}>
                {t(v)}
                <strong>
                  {money([sales, profit, amounts[2], expenses][i])}
                </strong>
              </div>
            ))}
          </div>
          <div className="grid">
            <div className="box">
              <div className="spread">
                <b>{t("Sales this week|इस हफ़्ते की बिक्री|આ અઠવાડિયાનું વેચાણ")}</b>
                <small>{t("Sample data|नमूना डेटा|નમૂનાના આંકડા")}</small>
              </div>
              <div id="bars">
                {data.map((v, i) => (
                  <div key={i}>
                    <small>{money(v)}</small>
                    <i style={{ height: (v / Math.max(...data)) * 80 + "%" }} />
                    <b>
                      {
                        t("M T W T F S S|सो मं बु गु शु श र|સો મં બુ ગુ શુ શ ર").split(
                          " ",
                        )[i]
                      }
                    </b>
                  </div>
                ))}
              </div>
            </div>
            <div className="box">
              <b>{t("Stock on hand|बाकी स्टॉक|બાકી સ્ટોક")}</b>
              <div id="stock">
                {names.map((v, i) => (
                  <div className="line" key={v}>
                    {t(v)}
                    <b>{stock[i]}</b>
                  </div>
                ))}
              </div>
              <div className="insight" id="insight">
                {low < 0
                  ? t(
                      "All products above 5 units|सभी उत्पाद 5 से ज़्यादा|બધા ઉત્પાદનો 5થી વધુ",
                    )
                  : "⚠ " +
                    t("Low stock|कम स्टॉक|ઓછો સ્ટોક") +
                    " · " +
                    t(names[low]) +
                    " · " +
                    stock[low]}
              </div>
            </div>
          </div>
          <div className="tools">
            <button
              id="expense"
              disabled={closed || amounts[0] < 50}
              onClick={() => dispatch({ type: "expense" })}
            >
              {t("Cash expense|नकद खर्च|રોકડ ખર્ચ")} −₹50
            </button>
            <button
              id="undo"
              disabled={closed || !state.bills.length}
              onClick={() => dispatch({ type: "refund" })}
            >
              {t("Return last bill|पिछला बिल वापस करें|છેલ્લું બિલ પરત કરો")}
            </button>
            <button
              id="closeDay"
              disabled={closed}
              onClick={() => dispatch({ type: "close" })}
            >
              {t("Close demo day|डेमो दिन बंद करें|ડેમો દિવસ બંધ કરો")} ↗
            </button>
            <a href="#counter">
              ↑ {t("Back to billing|बिलिंग पर जाएँ|બિલિંગ પર જાઓ")}
            </a>
          </div>
          <div id="message" role="status">
            {closed && "✓ " + t("Day closed|दिन बंद|દિવસ બંધ") + " · "}
            {channels.map((v, i) => t(v) + " " + money(amounts[i])).join(" / ")}
          </div>
          <details>
            <summary>
              {t("How these numbers work|ये आँकड़े कैसे बने|આ આંકડા કેવી રીતે ગણાય છે")}
            </summary>
            <p>
              {t(
                "Start with ₹850 in UPI sales, ₹640 in costs and ₹1,250 opening cash. Profit is sales less sample product costs and cash expenses. A full return reverses the latest demo bill and restores stock. Tax and fees are excluded.|शुरुआत में ₹850 की UPI बिक्री, ₹640 की लागत और ₹1,250 नकद हैं। लाभ में से उत्पाद की लागत और नकद खर्च घटते हैं। वापसी पर आखिरी डेमो बिल रद्द होता है और स्टॉक लौटता है। कर और शुल्क शामिल नहीं हैं।|શરૂઆતમાં ₹850નું UPI વેચાણ, ₹640 ખર્ચ અને ₹1,250 રોકડ છે. વેચાણમાંથી માલની કિંમત અને રોકડ ખર્ચ બાદ કરીને નફો મળે છે. વળતરથી છેલ્લું ડેમો બિલ રદ થાય છે અને સ્ટોક પાછો આવે છે. કર અને ફી સામેલ નથી.",
              )}
            </p>
          </details>
        </div>
      </section>
      <section id="day">
        <div className="wrap">
          <div className="kicker">
            02　/　{t("Product tour|प्रोडक्ट टूर|પ્રોડક્ટ ટૂર")}
          </div>
          <h2>
            {t("A day behind the counter.|दुकान का एक दिन।|દુકાનનો એક દિવસ.")}
          </h2>
          <div className="journey">
            <div id="steps" ref={steps}>
              {journey.map(([time, name, description], index) => (
                <button
                  key={time}
                  aria-pressed={index === step}
                  onClick={() => setStep(index)}
                >
                  <small>{time}</small>
                  <b>{t(name)}</b>
                  <span>{t(description)}</span>
                </button>
              ))}
            </div>
            <div className="screen">
              <div className="phone">
                <div className="notch"></div>
                <small>
                  BizFlow　 / 　<span id="clock">{journey[step][0]}</span>
                </small>
                <h3 id="screenTitle">{t(journey[step][3])}</h3>
                <div id="screenBody">
                  <strong>{journey[step][4]}</strong>
                  <div className="mini">
                    {journey.slice(0, step + 1).map(([time, name]) => (
                      <div key={time} className="line">
                        {time}
                        <b>{t(name)}</b>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <small>{t("Illustrative walkthrough|उदाहरण|ઉદાહરણ")}</small>
            </div>
          </div>
        </div>
      </section>
      <section id="time" className="wrap">
        <div className="kicker">
          03　/　{t("Time calculator|समय कैलकुलेटर|સમય કેલ્ક્યુલેટર")}
        </div>
        <h2>
          {t("What could you save?|कितना समय बच सकता है?|કેટલો સમય બચી શકે?")}
        </h2>
        <div className="calc">
          <div id="sliders">
            {sliderData.map(([label, min, max], index) => (
              <label key={label}>
                <span className="line">
                  {t(label)}
                  <b>{values[index]}</b>
                </span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  value={values[index]}
                  onChange={(e) =>
                    setValues(
                      values.map((v, i) =>
                        i === index ? Number(e.target.value) : v,
                      ),
                    )
                  }
                />
              </label>
            ))}
          </div>
          <div className="result">
            <small>
              {t(
                "Estimated hours per month|हर महीने अनुमानित घंटे|દર મહિને અંદાજિત કલાક",
              )}
            </small>
            <strong id="hours" aria-live="polite">
              {hoursSaved(values)}
            </strong>
            <p id="formula">{values.join(" × ")} ÷ 3,600</p>
            <p>
              {t(
                "Based on your assumptions. Actual times vary.|आपके अनुमान पर आधारित। असली समय अलग हो सकता है।|તમારા અંદાજ પર આધારિત. ખરેખર લાગતો સમય અલગ હોઈ શકે.",
              )}
            </p>
          </div>
        </div>
      </section>
      <section id="faq" className="wrap">
        <h2>{t("Good to know|ज़रूरी जानकारी|જાણવા જેવું")}</h2>
        <details>
          <summary>
            {t(
              "Will this change my shop’s records?|क्या इससे मेरे असली रिकॉर्ड बदलेंगे?|શું મારા સાચા રેકોર્ડ બદલાશે?",
            )}
          </summary>
          <p>
            {t(
              "No. This demo uses sample figures only. Refresh to start over.|नहीं। इस डेमो में केवल उदाहरण हैं। फिर से शुरू करने के लिए पेज रीफ़्रेश करें।|ના. આ ડેમોમાં માત્ર ઉદાહરણ છે. ફરી શરૂ કરવા પેજ રિફ્રેશ કરો.",
            )}
          </p>
        </details>
        <details>
          <summary>
            {t(
              "How does Udhaar work?|उधार कैसे काम करता है?|ઉધાર કેવી રીતે કામ કરે છે?",
            )}
          </summary>
          <p>
            {t(
              "Choose Udhaar to add the bill to outstanding credit. Your cash and UPI totals stay the same.|उधार चुनने पर बिल बकाया में जुड़ता है। नकद और UPI की राशि नहीं बदलती।|ઉધાર પસંદ કરવાથી બિલ બાકી રકમમાં ઉમેરાય છે. રોકડ અને UPI બદલાતા નથી.",
            )}
          </p>
        </details>
        <details>
          <summary>
            {t(
              "Can staff see expected cash?|क्या कर्मचारी अपेक्षित नकद देख सकते हैं?|શું કર્મચારી અપેક્ષિત રોકડ જોઈ શકે છે?",
            )}
          </summary>
          <p>
            {t(
              "In BizFlow, employees can submit a count without seeing expected cash. Managers and owners can review differences. This preview shows the owner view.|कर्मचारी अपेक्षित राशि देखे बिना नकद गिनती जमा करते हैं। मालिक और मैनेजर अंतर देख सकते हैं। यह मालिक का डेमो है।|કર્મચારીઓ અપેક્ષિત રકમ જોયા વગર ગણતરી આપે છે. માલિક અને મેનેજર તફાવત જોઈ શકે છે. આ માલિકનો ડેમો છે.",
            )}
          </p>
        </details>
      </section>
      <footer>
        <b>BizFlow</b>
        <a href="/dashboard?register=1">
          {t("Create an account|खाता बनाएँ|ખાતું બનાવો")} ↗
        </a>
        <a className="pill" href="#counter">
          {t("Try another bill|एक और बिल बनाएँ|બીજું બિલ બનાવો")} ↑
        </a>
      </footer>
    </div>
  );
}
