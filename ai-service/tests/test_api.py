"""Automated API & parity tests untuk Firaza AI Service (FastAPI + XGBoost H=3)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app

LIVE_SNAPSHOT_2026_12_09 = [
    {
        "item_id": 1,
        "sku": "BJ-001",
        "name": "Handuk Bordir",
        "category": "Barang Jadi",
        "current_stock": 84,
        "min_stock": 30,
        "pct_of_min_stock": 280.0,
        "avg_daily_out_7d": 4.14,
        "avg_daily_out_30d": 4.0,
        "days_of_supply": 21.0,
        "is_packaging": 0,
    },
    {
        "item_id": 2,
        "sku": "BJ-002",
        "name": "Sajadah",
        "category": "Barang Jadi",
        "current_stock": 18,
        "min_stock": 30,
        "pct_of_min_stock": 60.0,
        "avg_daily_out_7d": 6.0,
        "avg_daily_out_30d": 6.0,
        "days_of_supply": 3.0,
        "is_packaging": 0,
    },
    {
        "item_id": 6,
        "sku": "BJ-003",
        "name": "Kartu Ucapan",
        "category": "Barang Jadi",
        "current_stock": 55,
        "min_stock": 50,
        "pct_of_min_stock": 110.0,
        "avg_daily_out_7d": 9.43,
        "avg_daily_out_30d": 8.0,
        "days_of_supply": 6.9,
        "is_packaging": 0,
    },
    {
        "item_id": 7,
        "sku": "BJ-004",
        "name": "Handuk Mandi",
        "category": "Barang Jadi",
        "current_stock": 120,
        "min_stock": 40,
        "pct_of_min_stock": 300.0,
        "avg_daily_out_7d": 4.14,
        "avg_daily_out_30d": 4.0,
        "days_of_supply": 30.0,
        "is_packaging": 0,
    },
    {
        "item_id": 8,
        "sku": "BJ-005",
        "name": "Pouch Kanvas",
        "category": "Barang Jadi",
        "current_stock": 60,
        "min_stock": 20,
        "pct_of_min_stock": 300.0,
        "avg_daily_out_7d": 2.43,
        "avg_daily_out_30d": 2.5,
        "days_of_supply": 24.0,
        "is_packaging": 0,
    },
    {
        "item_id": 3,
        "sku": "BK-001",
        "name": "Box Hampers",
        "category": "Bahan Kemasan",
        "current_stock": 12,
        "min_stock": 40,
        "pct_of_min_stock": 30.0,
        "avg_daily_out_7d": 6.0,
        "avg_daily_out_30d": 6.0,
        "days_of_supply": 2.0,
        "is_packaging": 1,
    },
    {
        "item_id": 4,
        "sku": "BK-002",
        "name": "Pita Satin",
        "category": "Bahan Kemasan",
        "current_stock": 8,
        "min_stock": 20,
        "pct_of_min_stock": 40.0,
        "avg_daily_out_7d": 4.14,
        "avg_daily_out_30d": 4.0,
        "days_of_supply": 2.0,
        "is_packaging": 1,
    },
    {
        "item_id": 5,
        "sku": "BK-003",
        "name": "Paper Bag",
        "category": "Bahan Kemasan",
        "current_stock": 28,
        "min_stock": 25,
        "pct_of_min_stock": 112.0,
        "avg_daily_out_7d": 5.14,
        "avg_daily_out_30d": 4.5,
        "days_of_supply": 6.2,
        "is_packaging": 1,
    },
]

EXPECTED_STATUS_2026_12_09 = {
    "BJ-001": "Safe",
    "BJ-002": "Restock Priority",
    "BJ-003": "Restock Priority",
    "BJ-004": "Safe",
    "BJ-005": "Safe",
    "BK-001": "Restock Priority",
    "BK-002": "Restock Priority",
    "BK-003": "Restock Priority",
}


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_root_and_health(client: TestClient) -> None:
    root_res = client.get("/")
    assert root_res.status_code == 200
    assert root_res.json()["docs"] == "/docs"

    health_res = client.get("/health")
    assert health_res.status_code == 200
    body = health_res.json()
    assert body["status"] == "ok"
    assert body["model_loaded"] is True
    assert body["model_name"] == "XGBClassifier_H3"
    assert body["horizon_days"] == 3
    assert body["feature_count"] == 17


def test_predict_batch_parity_with_notebook_snapshot(client: TestClient) -> None:
    res = client.post(
        "/predict",
        json={
            "reference_date": "2026-12-09",
            "items": LIVE_SNAPSHOT_2026_12_09,
        },
    )
    assert res.status_code == 200
    body = res.json()

    assert body["model_name"] == "XGBClassifier_H3"
    assert body["horizon_days"] == 3
    assert body["reference_date"] == "2026-12-09"
    assert body["count"] == 8
    assert body["summary"] == {
        "restock_priority_count": 5,
        "need_attention_count": 0,
        "safe_count": 3,
    }

    by_sku = {p["sku"]: p for p in body["predictions"]}
    for sku, expected_status in EXPECTED_STATUS_2026_12_09.items():
        pred = by_sku[sku]
        assert pred["predicted_status"] == expected_status, f"Mismatch status untuk {sku}"
        assert 0.0 <= pred["confidence"] <= 1.0
        assert pred["confidence"] >= 0.99
        assert pred["confidence_level"] == "High"
        assert pred["summary_source"] == "fallback_rule_sql"
        assert pred["avg_daily_out_7d"] >= 0.0
        assert pred["avg_daily_out_30d"] >= 0.0
        assert pred["days_of_supply"] >= 0.0
        assert pred["pct_of_min_stock"] >= 0.0
        assert pred["reason_text"].strip() != ""
        assert pred["recommendation_text"].strip() != ""
        assert abs(sum(pred["class_probabilities"].values()) - 1.0) < 0.01


def test_predict_single_auto_computes_optional_fields(client: TestClient) -> None:
    res = client.post(
        "/predict/single?reference_date=2026-12-09",
        json={
            "sku": "BK-003",
            "name": "Paper Bag",
            "category": "Bahan Kemasan",
            "current_stock": 28,
            "min_stock": 25,
            "avg_daily_out_7d": 5.14,
            "avg_daily_out_30d": 4.5,
        },
    )
    assert res.status_code == 200
    pred = res.json()
    assert pred["sku"] == "BK-003"
    assert pred["predicted_status"] == "Restock Priority"
    assert pred["pct_of_min_stock"] == 112.0
    assert pred["days_of_supply"] == 6.2
    assert "bottleneck" in pred["recommendation_text"].lower()


def test_predict_edge_cases_zero_values_and_bool_packaging(client: TestClient) -> None:
    res = client.post(
        "/predict",
        json={
            "reference_date": "2026-12-26",
            "items": [
                {
                    "sku": "EDGE-ZERO-ALL",
                    "name": "Item Kosong",
                    "category": "Barang Jadi",
                    "current_stock": 0,
                    "min_stock": 0,
                    "avg_daily_out_7d": 0.0,
                    "avg_daily_out_30d": 0.0,
                    "is_packaging": False,
                },
                {
                    "sku": "EDGE-ZERO-DEMAND",
                    "name": "Kemasan Baru",
                    "category": "Bahan Kemasan",
                    "current_stock": 100,
                    "min_stock": 20,
                    "avg_daily_out_7d": 0.0,
                    "avg_daily_out_30d": 0.0,
                    "is_packaging": True,
                },
            ],
        },
    )
    assert res.status_code == 200
    preds = {p["sku"]: p for p in res.json()["predictions"]}
    assert preds["EDGE-ZERO-ALL"]["days_of_supply"] == 99.0
    assert preds["EDGE-ZERO-ALL"]["pct_of_min_stock"] == 0.0
    assert preds["EDGE-ZERO-DEMAND"]["predicted_status"] == "Safe"
    assert preds["EDGE-ZERO-DEMAND"]["days_of_supply"] == 99.0


def test_validation_errors_return_422(client: TestClient) -> None:
    empty_res = client.post("/predict", json={"items": []})
    assert empty_res.status_code == 422

    neg_res = client.post(
        "/predict",
        json={
            "items": [
                {
                    "sku": "BAD-001",
                    "current_stock": -5,
                    "min_stock": 10,
                    "avg_daily_out_7d": 1.0,
                    "avg_daily_out_30d": 1.0,
                }
            ]
        },
    )
    assert neg_res.status_code == 422
