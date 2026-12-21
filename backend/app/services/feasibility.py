"""Deterministic financial feasibility engine.

Every number here is plain arithmetic on the user's assumptions. No model, no LLM. Results are
pre-tax projections, not forecasts, and never a guarantee of success.
"""

from dataclasses import asdict, dataclass, replace

from pydantic import BaseModel, Field, model_validator

HORIZON_MONTHS = 60


class FeasibilityInputs(BaseModel):
    business_type: str = Field(min_length=2, max_length=80)
    location_label: str = Field(min_length=2, max_length=200)
    initial_investment: float = Field(ge=0, le=1e11, description="Fit-out, equipment, deposits (₹)")
    initial_inventory: float = Field(default=0, ge=0, le=1e11, description="Opening stock (₹)")
    monthly_rent: float = Field(ge=0, le=1e9)
    monthly_salaries: float = Field(ge=0, le=1e9)
    monthly_utilities: float = Field(ge=0, le=1e9)
    monthly_marketing: float = Field(ge=0, le=1e9)
    other_monthly_expenses: float = Field(default=0, ge=0, le=1e9)
    cogs_pct: float = Field(gt=0, lt=100, description="Cost of goods sold as % of sales")
    expected_daily_customers: float = Field(gt=0, le=1e6)
    average_transaction_value: float = Field(gt=0, le=1e7)
    operating_days_per_month: int = Field(ge=1, le=31)
    ramp_up_months: int = Field(default=0, ge=0, le=24, description="Months to reach full footfall, from 50%")
    optimistic_customers_pct: float = Field(default=20, ge=0, le=200)
    optimistic_atv_pct: float = Field(default=10, ge=0, le=200)
    pessimistic_customers_pct: float = Field(default=25, ge=0, le=95)
    pessimistic_atv_pct: float = Field(default=10, ge=0, le=95)
    pessimistic_cost_pct: float = Field(default=10, ge=0, le=200)

    @model_validator(mode="after")
    def sane(self):
        if self.initial_investment + self.initial_inventory <= 0:
            raise ValueError("Enter the initial investment or opening inventory")
        return self


@dataclass(frozen=True)
class Drivers:
    customers: float
    atv: float
    days: int
    cogs_pct: float
    rent: float
    salaries: float
    utilities: float
    marketing: float
    other: float
    investment: float
    ramp_months: int

    @property
    def opex(self) -> float:
        return self.rent + self.salaries + self.utilities + self.marketing + self.other


def _r(x: float | None, n: int = 2) -> float | None:
    return None if x is None else round(x, n)


def ramp_factor(month: int, ramp_months: int) -> float:
    """Linear ramp from 50% footfall in month 1 to 100% at month ramp_months + 1."""
    if ramp_months <= 0 or month > ramp_months:
        return 1.0
    return 0.5 + 0.5 * (month - 1) / ramp_months


def evaluate(d: Drivers) -> dict:
    revenue = d.customers * d.atv * d.days
    cogs = revenue * d.cogs_pct / 100
    gross = revenue - cogs
    opex = d.opex
    op_profit = gross - opex
    margin = 1 - d.cogs_pct / 100
    be_revenue = opex / margin
    be_customers = be_revenue / (d.atv * d.days)

    cash = [{"month": 0, "revenue": 0.0, "costs": d.investment, "net": -d.investment, "cumulative": -d.investment}]
    cumulative = -d.investment
    payback = None
    for m in range(1, HORIZON_MONTHS + 1):
        rev_m = revenue * ramp_factor(m, d.ramp_months)
        costs_m = rev_m * d.cogs_pct / 100 + opex
        net = rev_m - costs_m
        cumulative += net
        cash.append(
            {"month": m, "revenue": _r(rev_m), "costs": _r(costs_m), "net": _r(net), "cumulative": _r(cumulative)}
        )
        if payback is None and cumulative >= 0:
            # Interpolate inside the month for a smoother figure.
            prev = cumulative - net
            payback = (m - 1) + (-prev / net if net > 0 else 1)
    year1_profit = sum(c["net"] for c in cash[1:13])
    return {
        "monthly_revenue": _r(revenue),
        "annual_revenue": _r(revenue * 12),
        "monthly_cogs": _r(cogs),
        "monthly_gross_profit": _r(gross),
        "gross_margin_pct": _r(margin * 100),
        "monthly_operating_expenses": _r(opex),
        "monthly_operating_profit": _r(op_profit),
        "annual_operating_profit": _r(op_profit * 12),
        "operating_margin_pct": _r(op_profit / revenue * 100 if revenue else 0),
        "break_even_monthly_revenue": _r(be_revenue),
        "break_even_daily_customers": _r(be_customers, 1),
        "break_even_headroom_pct": _r((d.customers / be_customers - 1) * 100 if be_customers else 0, 1),
        "total_investment": _r(d.investment),
        "payback_months": _r(payback, 1),
        "year1_net_cash_flow": _r(year1_profit),
        "annual_roi_pct": _r(op_profit * 12 / d.investment * 100 if d.investment else 0, 1),
        "expense_breakdown": [
            {"name": "Cost of goods", "monthly": _r(cogs)},
            {"name": "Rent", "monthly": _r(d.rent)},
            {"name": "Salaries", "monthly": _r(d.salaries)},
            {"name": "Utilities", "monthly": _r(d.utilities)},
            {"name": "Marketing", "monthly": _r(d.marketing)},
            {"name": "Other", "monthly": _r(d.other)},
        ],
        "cash_flow": cash,
    }


def base_drivers(i: FeasibilityInputs) -> Drivers:
    return Drivers(
        customers=i.expected_daily_customers,
        atv=i.average_transaction_value,
        days=i.operating_days_per_month,
        cogs_pct=i.cogs_pct,
        rent=i.monthly_rent,
        salaries=i.monthly_salaries,
        utilities=i.monthly_utilities,
        marketing=i.monthly_marketing,
        other=i.other_monthly_expenses,
        investment=i.initial_investment + i.initial_inventory,
        ramp_months=i.ramp_up_months,
    )


def scale_costs(d: Drivers, factor: float) -> Drivers:
    return replace(
        d,
        rent=d.rent * factor,
        salaries=d.salaries * factor,
        utilities=d.utilities * factor,
        marketing=d.marketing * factor,
        other=d.other * factor,
    )


SENSITIVITY_DRIVERS = {
    "customers": "Daily customers",
    "atv": "Average bill value",
    "cogs_pct": "Cost of goods %",
    "rent": "Rent",
    "salaries": "Salaries",
}


def sensitivity(base: Drivers, step_pct: float = 10.0) -> list[dict]:
    """One-at-a-time ±step% change per driver; returns the effect on monthly operating profit."""
    base_profit = evaluate(base)["monthly_operating_profit"]
    rows = []
    for key, label in SENSITIVITY_DRIVERS.items():
        lo = replace(base, **{key: getattr(base, key) * (1 - step_pct / 100)})
        hi = replace(base, **{key: getattr(base, key) * (1 + step_pct / 100)})
        p_lo, p_hi = evaluate(lo)["monthly_operating_profit"], evaluate(hi)["monthly_operating_profit"]
        rows.append(
            {
                "driver": key,
                "label": label,
                "step_pct": step_pct,
                "profit_at_minus": p_lo,
                "profit_at_plus": p_hi,
                "swing": _r(abs(p_hi - p_lo)),
                "base_profit": base_profit,
            }
        )
    return sorted(rows, key=lambda r: r["swing"], reverse=True)


def run(i: FeasibilityInputs) -> dict:
    base = base_drivers(i)
    optimistic = replace(
        base,
        customers=base.customers * (1 + i.optimistic_customers_pct / 100),
        atv=base.atv * (1 + i.optimistic_atv_pct / 100),
    )
    pessimistic = scale_costs(
        replace(
            base,
            customers=base.customers * (1 - i.pessimistic_customers_pct / 100),
            atv=base.atv * (1 - i.pessimistic_atv_pct / 100),
        ),
        1 + i.pessimistic_cost_pct / 100,
    )
    scenarios = {
        name: evaluate(d) | {"drivers": asdict(d)}
        for name, d in (("optimistic", optimistic), ("base", base), ("pessimistic", pessimistic))
    }
    b = scenarios["base"]
    if b["monthly_operating_profit"] <= 0:
        headline = "At these assumptions the business does not cover its monthly costs."
    elif b["payback_months"] is None:
        headline = "Profitable each month, but the investment is not recovered within five years."
    else:
        headline = (
            f"At these assumptions the investment is recovered in about "
            f"{b['payback_months']:.0f} months in the base case."
        )
    return {
        "scenarios": scenarios,
        "sensitivity": sensitivity(base),
        "headline": headline,
        "provenance": {
            "assumptions": "user_entered",
            "calculations": "calculated (deterministic formulas)",
            "market_data": "not used in these calculations",
        },
        "formulas": {
            "monthly_revenue": "daily customers × average bill × operating days",
            "cost_of_goods": "monthly revenue × cost of goods %",
            "operating_profit": "revenue − cost of goods − (rent + salaries + utilities + marketing + other)",
            "break_even_revenue": "monthly operating expenses ÷ (1 − cost of goods %)",
            "payback": "first month in which cumulative cash flow (after the initial investment) reaches zero",
        },
        "disclaimer": (
            "Pre-tax projection built from your assumptions. It is not a forecast or a guarantee; "
            "real results depend on factors not modelled here."
        ),
    }
