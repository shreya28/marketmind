import pytest

from app.services.feasibility import FeasibilityInputs, base_drivers, evaluate, ramp_factor, run, sensitivity

BASE = dict(
    business_type="Supermarket",
    location_label="Tenkasi",
    initial_investment=1_000_000,
    initial_inventory=200_000,
    monthly_rent=50_000,
    monthly_salaries=100_000,
    monthly_utilities=20_000,
    monthly_marketing=10_000,
    other_monthly_expenses=20_000,
    cogs_pct=80,
    expected_daily_customers=200,
    average_transaction_value=500,
    operating_days_per_month=30,
    ramp_up_months=0,
)


def test_hand_calculated_base_case():
    r = evaluate(base_drivers(FeasibilityInputs(**BASE)))
    # revenue = 200 * 500 * 30 = 30,00,000 ; COGS 80% = 24,00,000 ; gross = 6,00,000
    assert r["monthly_revenue"] == 3_000_000
    assert r["annual_revenue"] == 36_000_000
    assert r["monthly_cogs"] == 2_400_000
    assert r["monthly_gross_profit"] == 600_000
    # opex = 50k + 100k + 20k + 10k + 20k = 2,00,000 -> operating profit 4,00,000
    assert r["monthly_operating_expenses"] == 200_000
    assert r["monthly_operating_profit"] == 400_000
    # break-even revenue = 2,00,000 / 0.2 = 10,00,000 -> 10,00,000 / (500*30) = 66.7 customers/day
    assert r["break_even_monthly_revenue"] == 1_000_000
    assert r["break_even_daily_customers"] == pytest.approx(66.7, abs=0.05)
    # investment 12,00,000 recovered at 4,00,000 a month -> exactly 3 months
    assert r["total_investment"] == 1_200_000
    assert r["payback_months"] == pytest.approx(3.0, abs=1e-6)
    assert r["cash_flow"][0]["cumulative"] == -1_200_000
    assert r["cash_flow"][3]["cumulative"] == pytest.approx(0, abs=0.01)


def test_cash_flow_sums_are_consistent():
    r = evaluate(base_drivers(FeasibilityInputs(**BASE | {"ramp_up_months": 6})))
    nets = sum(m["net"] for m in r["cash_flow"][1:])
    assert r["cash_flow"][-1]["cumulative"] == pytest.approx(nets - 1_200_000, abs=1)


def test_ramp_up_is_linear_from_half():
    assert ramp_factor(1, 4) == 0.5
    assert ramp_factor(3, 4) == pytest.approx(0.75)
    assert ramp_factor(5, 4) == 1.0
    assert ramp_factor(1, 0) == 1.0


def test_loss_making_case_has_no_payback():
    r = evaluate(base_drivers(FeasibilityInputs(**BASE | {"expected_daily_customers": 50})))
    assert r["monthly_operating_profit"] < 0
    assert r["payback_months"] is None


def test_scenarios_are_ordered_and_documented():
    out = run(FeasibilityInputs(**BASE))
    p = [out["scenarios"][s]["monthly_operating_profit"] for s in ("pessimistic", "base", "optimistic")]
    assert p[0] < p[1] < p[2]
    assert out["provenance"]["assumptions"] == "user_entered"
    assert "not a forecast" in out["disclaimer"]


def test_sensitivity_matches_direct_recalculation():
    d = base_drivers(FeasibilityInputs(**BASE))
    rows = {r["driver"]: r for r in sensitivity(d, 10)}
    # +10% customers -> revenue 33,00,000, gross 6,60,000, profit 4,60,000
    assert rows["customers"]["profit_at_plus"] == pytest.approx(460_000)
    # -10% rent -> opex 1,95,000 -> profit 4,05,000
    assert rows["rent"]["profit_at_minus"] == pytest.approx(405_000)


@pytest.mark.parametrize(
    "field,value",
    [
        ("cogs_pct", 100),
        ("cogs_pct", 0),
        ("expected_daily_customers", 0),
        ("operating_days_per_month", 32),
        ("monthly_rent", -1),
    ],
)
def test_invalid_inputs_rejected(field, value):
    with pytest.raises(ValueError):
        FeasibilityInputs(**BASE | {field: value})


def test_api_calculate_and_save(analyst, viewer):
    r = viewer.post("/api/v1/feasibility/calculate", json=BASE)
    assert r.status_code == 200
    assert r.json()["scenarios"]["base"]["monthly_revenue"] == 3_000_000
    r = viewer.post("/api/v1/feasibility", json={"title": "Test", "inputs": BASE})
    assert r.status_code == 403  # viewers cannot save
    r = analyst.post("/api/v1/feasibility", json={"title": "Supermarket test", "inputs": BASE})
    assert r.status_code == 201
    assert (
        analyst.get(f"/api/v1/feasibility/{r.json()['id']}").json()["results"]["scenarios"]["base"][
            "monthly_operating_profit"
        ]
        == 400_000
    )
    bad = analyst.post("/api/v1/feasibility/calculate", json=BASE | {"cogs_pct": 150})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "validation_error"
