"""Builds the reference spreadsheets and exports their values as test fixtures.

The formulas here are written from the rules in README.md, not from the
TypeScript. They use PMT, PV, IRR and ROUND on ordinary spreadsheet floats,
while the engine uses exact integers and fractions. LibreOffice calculates
the values, and nothing in this file computes an expected result itself.

Usage: python3 reference/build_reference.py   (needs openpyxl and LibreOffice)
"""
import json, os, random, shutil, subprocess, tempfile
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter as L

HERE = os.path.dirname(os.path.abspath(__file__))
FIXTURES = os.path.join(HERE, "..", "tests", "fixtures")
BLUE, BLACK, BOLD = Font(name="Arial", size=10, color="0000FF"), Font(name="Arial", size=10), Font(name="Arial", size=10, bold=True)
HEAD = PatternFill("solid", fgColor="D9E1F2")
USD, PCT = '$#,##0.00;($#,##0.00);"-"', "0.0000%"

LINES = ["purchase", "purchaseCosts", "rehab", "loanProceeds", "loanCosts", "interest", "principal", "payoff",
         "rent", "vacancy", "management", "maintenance", "capexReserve", "taxes", "insurance", "hoa", "utilities",
         "sale", "sellingCosts"]

# ---------------------------------------------------------------- inputs
def usd(x): return round(x * 100)
def pct(x): return round(x * 10_000)

BASE_P = dict(purchasePrice=usd(265000), rehabBudget=usd(62000), rehabMonths=4, afterRepairValue=usd(440000),
              monthlyRent=usd(2950), annualTaxes=usd(3600), annualInsurance=usd(1450), monthlyHoa=0, monthlyUtilities=usd(225))
BASE_A = dict(
    purchaseCosts=pct(1.5), rehabContingency=pct(10),
    bridge=dict(purchaseLtv=pct(85), rehabFinanced=pct(100), maxArvLtv=pct(70), annualRate=pct(10.5), points=pct(2),
                flatFees=usd(1495), termMonths=12),
    refinance=dict(ltv=pct(75), annualRate=pct(7.125), termMonths=360, costs=pct(1.5), flatCosts=usd(2500),
                   seasoningMonths=6, minDscr=1_200_000),
    holdLoan=dict(ltv=pct(75), annualRate=pct(6.875), termMonths=360, costs=pct(1), flatCosts=usd(2500)),
    flipMarketingMonths=3, sellingCosts=pct(7), leaseUpMonths=1, vacancy=pct(5), management=pct(8), maintenance=pct(5),
    capexReserve=pct(5), rentGrowth=pct(3), expenseGrowth=pct(3), appreciation=pct(3), horizonMonths=60)

def case(name, p=None, **a):
    prop = {**BASE_P, **(p or {}), "id": name, "name": name}
    assume = json.loads(json.dumps(BASE_A))
    for k, v in a.items():
        if isinstance(v, dict): assume[k].update(v)
        else: assume[k] = v
    return dict(name=name, property=prop, assumptions=assume)

NAMED = [
    case("Base"),
    case("CashOut", dict(purchasePrice=usd(122000), rehabBudget=usd(46000), rehabMonths=3, afterRepairValue=usd(245000), monthlyRent=usd(2350))),
    case("AllCash", bridge=None, holdLoan=None),
    case("ZeroRate", refinance=dict(annualRate=0, minDscr=0), holdLoan=dict(annualRate=0), bridge=dict(annualRate=0)),
    case("ArvCapBinds", dict(afterRepairValue=usd(330000))),
    case("NoRehab", dict(rehabBudget=0, rehabMonths=0), leaseUpMonths=0),
    case("OddCents", dict(purchasePrice=26543217, rehabBudget=6123457, afterRepairValue=44012349, monthlyRent=294733,
                          annualTaxes=361013, annualInsurance=145007, monthlyHoa=8733, monthlyUtilities=22519)),
    case("ShortLoan", refinance=dict(termMonths=24, minDscr=0), holdLoan=dict(termMonths=36)),
    case("RentTooLow", dict(monthlyRent=usd(400))),
]

def surprise_cases(n, seed=314):
    """Short bridge loans that run late, with rehab over or under plan."""
    r = random.Random(seed); out = []
    for i, c in enumerate(random_cases(n, seed)):
        c["name"] = c["property"]["id"] = c["property"]["name"] = f"S{i+1:02d}"
        c["assumptions"]["bridge"].update(termMonths=r.randint(1, 8), extension=dict(months=r.randint(1, 4), fee=r.randint(0, 25_000)))
        c["rehabVariance"] = r.randint(-c["property"]["rehabBudget"], c["property"]["rehabBudget"])
        out.append(c)
    return out

def random_cases(n, seed=20261223):
    r = random.Random(seed); out = []
    for i in range(n):
        price = r.randint(8_000_000, 90_000_000)
        arv = int(price * r.uniform(1.0, 2.1))
        p = dict(purchasePrice=price, rehabBudget=r.randint(100_000, 15_000_000), rehabMonths=r.randint(1, 9),
                 afterRepairValue=arv, monthlyRent=int(arv * r.uniform(0.004, 0.013)), annualTaxes=r.randint(80_000, 1_200_000),
                 annualInsurance=r.randint(50_000, 400_000), monthlyHoa=r.choice([0, r.randint(1_000, 50_000)]),
                 monthlyUtilities=r.randint(0, 40_000))
        eighth = lambda lo, hi: r.randint(lo * 8, hi * 8) * 1250
        out.append(case(f"R{i+1:02d}", p,
            purchaseCosts=r.randint(0, 30_000), rehabContingency=r.randint(0, 250_000),
            bridge=dict(purchaseLtv=r.randint(500_000, 950_000), rehabFinanced=r.randint(0, 1_000_000), maxArvLtv=r.randint(550_000, 800_000),
                        annualRate=eighth(8, 14), points=eighth(0, 4), flatFees=r.randint(0, 300_000), termMonths=24),
            refinance=dict(ltv=r.randint(600_000, 800_000), annualRate=eighth(4, 11), termMonths=r.choice([180, 240, 300, 360]),
                           costs=r.randint(0, 30_000), flatCosts=r.randint(0, 500_000), seasoningMonths=r.randint(0, 12),
                           minDscr=r.choice([0, 1_000_000, 1_150_000, 1_250_000])),
            holdLoan=dict(ltv=r.randint(500_000, 850_000), annualRate=r.randint(35_000, 110_000), termMonths=r.choice([180, 360]),
                          costs=r.randint(0, 30_000), flatCosts=r.randint(0, 500_000)),
            flipMarketingMonths=r.randint(1, 8), sellingCosts=r.randint(20_000, 90_000), leaseUpMonths=r.randint(0, 3),
            vacancy=r.randint(0, 120_000), management=r.randint(0, 120_000), maintenance=r.randint(0, 120_000), capexReserve=r.randint(0, 100_000),
            rentGrowth=r.randint(-20_000, 60_000), expenseGrowth=r.randint(0, 70_000), appreciation=r.randint(-40_000, 70_000),
            horizonMonths=r.randint(26, 84)))
    return out

# ---------------------------------------------------------------- one deal sheet
def deal_sheet(wb, c, strategy):
    ws = wb.create_sheet(f"{c['name']}-{strategy}")
    p, a = c["property"], c["assumptions"]
    ref, row = {}, 1
    def put(cell, v, font=BLACK, fmt=None):
        ws[cell] = v; ws[cell].font = font
        if fmt: ws[cell].number_format = fmt
    def label(name, v, kind, font):
        nonlocal row
        row += 1
        put(f"A{row}", name); put(f"B{row}", v, font, {"usd": USD, "pct": PCT}.get(kind, "0.00##"))
        ref[name] = f"$B${row}"
    def inp(name, v, kind): label(name, {"usd": v / 100, "pct": v / 1e6}.get(kind, v), kind, BLUE)
    def calc(name, f, kind="usd"): label(name, "=" + f.format(**ref), kind, BLACK)

    put("A1", "Inputs (blue) and derived figures", BOLD)
    money = {"purchasePrice", "rehabBudget", "afterRepairValue", "monthlyRent", "annualTaxes", "annualInsurance", "monthlyHoa",
             "monthlyUtilities", "flatFees", "flatCosts"}
    months = {"rehabMonths", "flipMarketingMonths", "leaseUpMonths", "horizonMonths", "termMonths", "seasoningMonths"}
    kind = lambda k: "usd" if k in money else "n" if k in months else "pct"
    for k in BASE_P: inp(k, p[k], kind(k))
    for k, v in a.items():
        if not isinstance(v, dict) and v is not None: inp(k, v, kind(k))
    loan_key = {"flip": "bridge", "brrr": "bridge", "hold": "holdLoan"}[strategy]
    zero = {k: 0 for k in (BASE_A[loan_key])}
    zero["termMonths"] = 360
    for k, v in (a[loan_key] or zero).items():
        if k != "extension": inp("L_" + k, v, kind(k))
    ext = (a["bridge"] or {}).get("extension") if strategy != "hold" else None
    if ext: inp("X_months", ext["months"], "n"); inp("X_fee", ext["fee"], "pct")
    inp("rehabVariance", c.get("rehabVariance", 0), "usd")
    if strategy == "brrr":
        for k, v in a["refinance"].items():
            if k == "minDscr": label("R_minDscr", v / 1e6, "n", BLUE)
            else: inp("R_" + k, v, kind(k))

    calc("rehabTotal", "{rehabBudget}+ROUND({rehabBudget}*{rehabContingency},2)")
    calc("rehabActual", "{rehabTotal}+{rehabVariance}")
    if strategy == "hold":
        calc("loan0", "ROUNDDOWN(ROUND({purchasePrice}*{L_ltv},2),0)")
        calc("payment", "IF({loan0}=0,0,ROUND(-PMT({L_annualRate}/12,{L_termMonths},{loan0}),2))")
        calc("exitMonth", "{horizonMonths}", "n")
        calc("fundMonth", "0", "n")
        rate, term = ref["L_annualRate"], ref["L_termMonths"]
        last = a["horizonMonths"]
    else:
        calc("arvCap", "ROUND({afterRepairValue}*{L_maxArvLtv},2)")
        calc("holdback", "MIN({arvCap},ROUND({rehabTotal}*{L_rehabFinanced},2))")
        calc("loan0", "MIN(ROUND({purchasePrice}*{L_purchaseLtv},2),{arvCap}-{holdback})")
        calc("drawTotal", "MIN({holdback},ROUND({rehabActual}*{L_rehabFinanced},2))")
        if strategy == "flip":
            calc("exitMonth", "{rehabMonths}+{flipMarketingMonths}", "n")
            last = p["rehabMonths"] + a["flipMarketingMonths"]
        else:
            calc("refiMonth", "MAX({R_seasoningMonths},{rehabMonths}+{leaseUpMonths}+1)", "n")
            refi_m = max(a["refinance"]["seasoningMonths"], p["rehabMonths"] + a["leaseUpMonths"] + 1)
            calc("exitMonth", "{horizonMonths}", "n")
            last = a["horizonMonths"]
    calc("firstRentMonth", "{rehabMonths}+{leaseUpMonths}+1", "n")

    # Ledger starts in column D. First data row is month 0.
    cols = ["month"] + LINES + ["net", "cumulative", "loanBalance", "noi", "rentLevel", "taxLevel", "insLevel", "hoaLevel", "utilLevel", "valueLevel"]
    C = {name: L(4 + i) for i, name in enumerate(cols)}
    for name in cols:
        put(f"{C[name]}1", name, BOLD); ws[f"{C[name]}1"].fill = HEAD
    top, bottom = 2, 2 + last
    if strategy == "brrr":
        rr = top + refi_m   # the refinance row's NOI drives the DSCR limit
        calc("ltvLoan", "ROUNDDOWN(ROUND({afterRepairValue}*{R_ltv},2),0)")
        # The 1e-7 only absorbs float error when the quotient is already a whole cent or dollar.
        calc("maxPayment", "IF({R_minDscr}=0,0,ROUNDDOWN(MAX(0,%s%d)/{R_minDscr}+0.0000001,2))" % (C["noi"], rr))
        calc("dscrLoan", "IF({R_minDscr}=0,{ltvLoan},ROUNDDOWN(PV({R_annualRate}/12,{R_termMonths},-{maxPayment})+0.0000001,0))")
        calc("refiLoan", "MIN({ltvLoan},{dscrLoan})")
        calc("payment", "IF({refiLoan}=0,0,ROUND(-PMT({R_annualRate}/12,{R_termMonths},{refiLoan}),2))")
        calc("refiCosts", "IF({refiLoan}=0,0,ROUND({refiLoan}*{R_costs},2)+{R_flatCosts})")
        calc("fundMonth", "{refiMonth}", "n")
        rate, term = ref["R_annualRate"], ref["R_termMonths"]

    for m in range(last + 1):
        r, q = top + m, top + m - 1
        M = f"${C['month']}{r}"
        f = {k: "0" for k in LINES}
        levels = [("rentLevel", "monthlyRent", "rentGrowth"), ("taxLevel", "annualTaxes", "expenseGrowth"), ("insLevel", "annualInsurance", "expenseGrowth"),
                  ("hoaLevel", "monthlyHoa", "expenseGrowth"), ("utilLevel", "monthlyUtilities", "expenseGrowth")]
        for col, base, g in levels:
            f[col] = ref[base] if m <= 1 else f"IF(MOD({M}-1,12)=0,ROUND({C[col]}{q}*(1+{ref[g]}),2),{C[col]}{q})"
        v = C["valueLevel"]
        f["valueLevel"] = ref["afterRepairValue"] if m == 0 else f"IF(MOD({M},12)=0,ROUND({v}{q}*(1+{ref['appreciation']}),2),{v}{q})"
        bal = f"{C['loanBalance']}{q}"
        if m == 0:
            f["purchase"] = f"-{ref['purchasePrice']}"
            f["purchaseCosts"] = f"-ROUND({ref['purchasePrice']}*{ref['purchaseCosts']},2)"
            f["loanProceeds"] = ref["loan0"]
            if strategy == "hold":
                f["loanCosts"] = "-IF({loan0}=0,0,ROUND({loan0}*{L_costs},2)+{L_flatCosts})".format(**ref)
            else:
                f["loanCosts"] = "-IF({loan0}+{holdback}=0,0,ROUND(({loan0}+{holdback})*{L_points},2)+{L_flatFees})".format(**ref)
            f["noi"] = "0"
        else:
            rehabbing = f"{M}<={ref['rehabMonths']}"
            part = lambda total: f"IF({rehabbing},ROUND({total}*{M}/MAX(1,{ref['rehabMonths']}),2)-ROUND({total}*({M}-1)/MAX(1,{ref['rehabMonths']}),2),0)"
            f["rehab"] = f"-{part(ref['rehabActual'])}"
            rented = "FALSE" if strategy == "flip" else f"{M}>={ref['firstRentMonth']}"
            f["rent"] = f"IF({rented},{C['rentLevel']}{r},0)"
            R = f"{C['rent']}{r}"
            f["vacancy"] = f"-ROUND({R}*{ref['vacancy']},2)"
            f["management"] = f"-ROUND(({R}+{C['vacancy']}{r})*{ref['management']},2)"
            f["maintenance"] = f"-ROUND({R}*{ref['maintenance']},2)"
            f["capexReserve"] = f"-ROUND({R}*{ref['capexReserve']},2)"
            f["taxes"] = f"-ROUND({C['taxLevel']}{r}/12,2)"
            f["insurance"] = f"-ROUND({C['insLevel']}{r}/12,2)"
            f["hoa"] = f"-{C['hoaLevel']}{r}"
            f["utilities"] = f"IF({rented},0,-{C['utilLevel']}{r})"
            f["noi"] = f"SUM({C['rent']}{r}:{C['utilities']}{r})-{C['capexReserve']}{r}"
            amort_i = f"ROUND({bal}*{rate}/12,2)" if strategy != "flip" else ""
            amort_p = f"IF({M}-{ref['fundMonth']}>={term},{bal},MIN({bal},{ref['payment']}-{amort_i}))" if strategy != "flip" else ""
            bridge_i = f"ROUND({bal}*{ref['L_annualRate']}/12,2)"
            if strategy == "hold":
                f["interest"], f["principal"] = f"-{amort_i}", f"-{amort_p}"
            elif strategy == "flip":
                f["interest"], f["loanProceeds"] = f"-{bridge_i}", part(ref["drawTotal"])
            else:
                before = f"{M}<={ref['refiMonth']}"
                f["interest"] = f"-IF({before},{bridge_i},{amort_i})"
                f["principal"] = f"-IF({before},0,{amort_p})"
                f["loanProceeds"] = f"{part(ref['drawTotal'])}+IF({M}={ref['refiMonth']},{ref['refiLoan']},0)"
                f["loanCosts"] = f"-IF({M}={ref['refiMonth']},{ref['refiCosts']},0)"
                f["payoff"] = f"-IF({M}={ref['refiMonth']},{bal}+{part(ref['drawTotal'])},0)"
            if ext:
                leave = ref["exitMonth"] if strategy == "flip" else ref["refiMonth"]
                due = f"AND({M}>={ref['L_termMonths']},{M}<{leave},MOD({M}-{ref['L_termMonths']},{ref['X_months']})=0)"
                f["loanCosts"] += f"-IF({due},ROUND({C['loanBalance']}{r}*{ref['X_fee']},2),0)"
            if m == last:
                price = ref["afterRepairValue"] if strategy == "flip" else f"{v}{r}"
                f["sale"] = price
                f["sellingCosts"] = f"-ROUND({C['sale']}{r}*{ref['sellingCosts']},2)"
                owed = f"({bal}+{C['loanProceeds']}{r}+{C['principal']}{r})"
                f["payoff"] = f"-{owed}"
        f["net"] = f"SUM({C[LINES[0]]}{r}:{C[LINES[-1]]}{r})"
        f["cumulative"] = f"{C['net']}{r}" if m == 0 else f"ROUND({C['cumulative']}{q}+{C['net']}{r},2)"
        flow = f"{C['loanProceeds']}{r}+{C['principal']}{r}+{C['payoff']}{r}"
        f["loanBalance"] = f"ROUND({flow},2)" if m == 0 else f"ROUND({bal}+{flow},2)"
        put(f"{C['month']}{r}", m)
        for name, formula in f.items():
            put(f"{C[name]}{r}", "=" + formula, BLACK, USD)

    rng = lambda k: f"{C[k]}{top}:{C[k]}{bottom}"
    calc("profit", f"SUM({rng('net')})")
    calc("cashRequired", f"MAX(0,-MIN({rng('cumulative')}))")
    calc("equityMultiple", "IF({cashRequired}=0,0,({cashRequired}+{profit})/{cashRequired})", "n")
    calc("irr", f'IFERROR((1+IRR({rng("net")},0.01))^12-1,"n/a")', "pct")
    if strategy == "brrr":
        calc("cashLeftIn", f"MAX(0,-{C['cumulative']}{rr})")
        calc("netProceeds", "{refiLoan}-{refiCosts}+%s%d" % (C["payoff"], rr))
        calc("steadyMonth", "{refiMonth}+1", "n"); steady = refi_m + 1
    elif strategy == "hold":
        calc("steadyMonth", "{firstRentMonth}", "n"); steady = p["rehabMonths"] + a["leaseUpMonths"] + 1
    if strategy != "flip":
        s = top + steady
        calc("steadyNoi", f"{C['noi']}{s}")
        calc("debtService", f"-{C['interest']}{s}-{C['principal']}{s}")
        calc("steadyCashFlow", "{steadyNoi}+%s%d-{debtService}" % (C["capexReserve"], s))
        calc("dscr", 'IF({debtService}=0,"n/a",{steadyNoi}/{debtService})', "n")
        base = "{cashLeftIn}" if strategy == "brrr" else "{cashRequired}"
        calc("cashOnCash", 'IF(%s=0,"n/a",12*{steadyCashFlow}/%s)' % (base, base), "pct")
    ws.freeze_panes = "E2"
    ws.column_dimensions["A"].width = 22; ws.column_dimensions["B"].width = 16; ws.column_dimensions["C"].width = 3
    for name in cols: ws.column_dimensions[C[name]].width = 15
    return dict(ref=ref, C=C, top=top, last=last)

# ---------------------------------------------------------------- loan sheets
def loan_rows():
    r = random.Random(7125); rows = []
    for _ in range(400):
        rows.append((r.randint(1_000_000, 300_000_000), r.randint(0, 1200) * 125, r.choice([60, 120, 180, 240, 300, 360, 480]), r.randint(5_000, 2_000_000)))
    return rows
SCHEDULES = [(30_000_000, 71_250, 360), (24_123_457, 66_250, 180), (9_999_999, 0, 120), (18_750_000, 103_750, 360)]

def loan_sheets(wb):
    ws = wb.create_sheet("Loans"); rows = loan_rows()
    for i, h in enumerate(["principal", "annualRate", "termMonths", "payment", "maxPayment", "maxLoan"]):
        ws.cell(1, i + 1, h).font = BOLD; ws.column_dimensions[L(i + 1)].width = 17
    for i, (P, rate, n, cap) in enumerate(rows):
        k = i + 2
        vals = [P / 100, rate / 1e6, n, f"=ROUND(-PMT(B{k}/12,C{k},A{k}),2)", cap / 100, f"=ROUNDDOWN(PV(B{k}/12,C{k},-E{k})+0.0000001,0)"]
        for j, v in enumerate(vals):
            cell = ws.cell(k, j + 1, v); cell.font = BLACK if j in (3, 5) else BLUE
            cell.number_format = [USD, PCT, "0", USD, USD, USD][j]
    for s, (P, rate, n) in enumerate(SCHEDULES):
        w = wb.create_sheet(f"Schedule{s+1}")
        for cell, v in dict(A1="principal", B1=P / 100, A2="annualRate", B2=rate / 1e6, A3="termMonths", B3=n, A4="payment", B4="=ROUND(-PMT(B2/12,B3,B1),2)",
                            D1="period", E1="interest", F1="principal", G1="balance").items():
            w[cell] = v; w[cell].font = BLUE if cell in ("B1", "B2", "B3") else BLACK
        w["B1"].number_format = w["B4"].number_format = USD; w["B2"].number_format = PCT
        for m in range(1, n + 1):
            k = m + 1; prev = "$B$1" if m == 1 else f"G{k-1}"
            for col, v in zip("DEFG", [m, f"=ROUND({prev}*$B$2/12,2)", f"=IF(D{k}=$B$3,{prev},$B$4-E{k})", f"=ROUND({prev}-F{k},2)"]):
                w[f"{col}{k}"] = v; w[f"{col}{k}"].font = BLACK; w[f"{col}{k}"].number_format = USD if col != "D" else "0"
        for col in "ABDEFG": w.column_dimensions[col].width = 15

# ---------------------------------------------------------------- calculate and export
def recalc(path):
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["soffice", f"-env:UserInstallation=file://{d}/profile", "--headless", "--convert-to", "xlsx", "--outdir", d, path],
                       check=True, capture_output=True, timeout=600)
        out = os.path.join(d, os.path.basename(path)); shutil.copy(out, path)

def cents(v, where):
    c = round(v * 100)
    if abs(v * 100 - c) > 1e-3: raise SystemExit(f"{where} is not a whole cent: {v!r}")
    return c

def export(path, sheets, cases, loans):
    wb = load_workbook(path, data_only=True)
    for ws in wb:
        for r in ws.iter_rows():
            for c in r:
                if isinstance(c.value, str) and c.value.startswith("#"): raise SystemExit(f"Formula error {ws.title}!{c.coordinate}: {c.value}")
    out = dict(cases=[])
    for c in cases:
        deals = {}
        for s in ("brrr", "flip", "hold"):
            info = sheets[(c["name"], s)]; ws = wb[f"{c['name']}-{s}"]
            get = lambda k: ws[info["ref"][k].replace("$", "")].value
            cols = LINES + ["net", "cumulative", "loanBalance"]
            ledger = [[cents(ws[f"{info['C'][k]}{info['top']+m}"].value, f"{ws.title} {k} month {m}") for k in cols] for m in range(info["last"] + 1)]
            d = dict(ledger=ledger, profit=cents(get("profit"), "profit"), cashRequired=cents(get("cashRequired"), "cash"),
                     equityMultiple=get("equityMultiple"), irr=get("irr"))
            if s == "brrr":
                d["refinance"] = dict(month=get("refiMonth"), **{k: cents(get(v), v) for k, v in
                    dict(loan="refiLoan", costs="refiCosts", payment="payment", netProceeds="netProceeds", cashLeftIn="cashLeftIn").items()})
            if s != "flip":
                d["stabilized"] = dict(month=get("steadyMonth"), noi=cents(get("steadyNoi"), "noi"), debtService=cents(get("debtService"), "ds"),
                                       cashFlow=cents(get("steadyCashFlow"), "cf"), dscr=get("dscr"), cashOnCash=get("cashOnCash"))
            deals[s] = d
        out["cases"].append(dict(name=c["name"], rehabVariance=c.get("rehabVariance", 0), property=c["property"], assumptions=c["assumptions"], deals=deals))
    if loans:
        ws = wb["Loans"]
        out["loans"] = [dict(principal=P, annualRate=rate, termMonths=n, maxPayment=cap, payment=cents(ws.cell(i + 2, 4).value, "pmt"),
                             maxLoan=cents(ws.cell(i + 2, 6).value, "pv")) for i, (P, rate, n, cap) in enumerate(loan_rows())]
        out["schedules"] = [dict(principal=P, annualRate=rate, termMonths=n,
                                 rows=[[cents(wb[f"Schedule{s+1}"][f"{c}{m+1}"].value, "sched") for c in "EFG"] for m in range(1, n + 1)])
                            for s, (P, rate, n) in enumerate(SCHEDULES)]
    out["lines"] = LINES
    return out

def build(filename, cases, loans, fixture):
    wb = Workbook(); wb.remove(wb.active)
    ws = wb.create_sheet("Read me")
    for i, t in enumerate(["ParcelIQ reference workbook", "Every property and rate here is invented. Blue cells are inputs, black cells are formulas.",
                           "Each deal sheet is one scenario and strategy: inputs and results in columns A:B, monthly ledger from column D.",
                           "Changing a loan rate, price, rent or percentage recalculates the sheet.",
                           "Month counts (rehab, marketing, lease-up, seasoning, horizon) set how many rows a sheet has. To change those, edit build_reference.py and rebuild.",
                           "Month 0 is closing. Positive amounts are cash to the investor."]):
        ws.cell(i + 1, 1, t).font = BOLD if i == 0 else BLACK
    ws.column_dimensions["A"].width = 130
    if loans: loan_sheets(wb)
    sheets = {(c["name"], s): deal_sheet(wb, c, s) for c in cases for s in ("brrr", "flip", "hold")}
    path = os.path.join(HERE, filename); wb.save(path); recalc(path)
    data = export(path, sheets, cases, loans)
    with open(os.path.join(FIXTURES, fixture), "w") as fh: json.dump(data, fh, separators=(",", ":"))
    print(filename, len(cases) * 3, "deal sheets;", sum(len(d["ledger"]) for c in data["cases"] for d in c["deals"].values()), "ledger rows")

if __name__ == "__main__":
    os.makedirs(FIXTURES, exist_ok=True)
    build("reference.xlsx", NAMED, True, "reference.json")
    build("stress.xlsx", random_cases(40) + surprise_cases(20), False, "stress.json")
