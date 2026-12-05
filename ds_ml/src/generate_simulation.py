"""
Generator Dataset Simulasi Operasional Firaza — Opsi 1 (8 SKU Figma x 730 Hari / 2 Tahun, 5 Kanal)
Mencakup efek musiman tahunan hampers (Ramadan/Idulfitri 2025 & 2026, Nataru, Twin-Date Promo),
audit stock_opname bulanan sepanjang 2 tahun, penomoran PO dinamis per tahun (PO-2024/2025/2026-xxx),
dan penyisipan anomali mentah terdokumentasi untuk Data Wrangling.

Catatan Playbook ASAH:
Seluruh data yang dihasilkan adalah DATA SIMULASI SINTETIS karena data operasional
rahasia Firaza tidak disediakan. Lihat docs/DATA_ASSUMPTIONS_AND_SOURCES.md.
"""

from __future__ import annotations

import argparse
import json
import math
import random
from datetime import date, datetime, timedelta

import pandas as pd

from config import (
    DATA_RAW_DIR,
    DEFAULT_SIMULATION_DAYS,
    MIN_SIMULATION_DAYS,
    RNG_SEED,
    WIB_TZ,
)

# 8 SKU aktif selaras dengan mockup Figma FS (Master data item & Dashboard)
# (sku, name, category, unit, initial_stock, min_stock, target_end_stock, target_out_30d)
ITEMS_SPEC = [
    ("BJ-001", "Handuk Bordir", "Barang Jadi", "pcs", 120, 30, 84, 120),   # avg 30d = 4.0 -> Safe (21.0d, 280%)
    ("BJ-002", "Sajadah", "Barang Jadi", "pcs", 95, 30, 18, 180),          # avg 30d = 6.0 -> Restock Priority (3.0d, 60%)
    ("BK-001", "Box Hampers", "Bahan Kemasan", "pcs", 140, 40, 12, 180),   # avg 30d = 6.0 -> Restock Priority (2.0d, 30%)
    ("BK-002", "Pita Satin", "Bahan Kemasan", "pcs", 90, 20, 8, 120),      # avg 30d = 4.0 -> Restock Priority (2.0d, 40%)
    ("BK-003", "Paper Bag", "Bahan Kemasan", "pcs", 90, 25, 28, 135),      # avg 30d = 4.5 -> Need Attention (6.2d, 112%)
    ("BJ-003", "Kartu Ucapan", "Barang Jadi", "pcs", 150, 50, 55, 240),    # avg 30d = 8.0 -> Need Attention (6.9d, 110%)
    ("BJ-004", "Handuk Mandi", "Barang Jadi", "pcs", 140, 40, 120, 120),   # avg 30d = 4.0 -> Safe (30.0d, 300%)
    ("BJ-005", "Pouch Kanvas", "Barang Jadi", "pcs", 85, 20, 60, 75),      # avg 30d = 2.5 -> Safe (24.0d, 300%)
]

# Metadata tambahan selaras UI/UX Figma terbaru (Supplier & Harga dalam Rupiah)
# (supplier_name, unit_price_jual_or_ref, cost_price_in)
ITEM_FINANCE_META: dict[str, tuple[str, int, int]] = {
    "BJ-001": ("CV Tekstil Harmoni", 20000, 14000),      # Handuk Bordir (Rp 20.000 selaras Figma Audit)
    "BJ-002": ("Tenun Berkah Mandiri", 35000, 24000),    # Sajadah
    "BK-001": ("Zara Shopia", 2000, 2000),               # Box Hampers (Zara Shopia & Rp 2.000 selaras Figma)
    "BK-002": ("Toko ABC", 2000, 2000),                  # Pita Satin (Rp 2.000 selaras Figma Kemasan)
    "BK-003": ("Mitra Kemas Nusantara", 3500, 3500),     # Paper Bag
    "BJ-003": ("Percetakan Indah", 1500, 1000),          # Kartu Ucapan
    "BJ-004": ("CV Tekstil Harmoni", 45000, 31000),      # Handuk Mandi
    "BJ-005": ("Konveksi Karya Jaya", 18000, 12500),     # Pouch Kanvas
}
ALT_SUPPLIERS = ("Toko ABC", "CV Sumber Makmur")
WHATSAPP_BUYERS = (
    "Aldi Irawan",
    "Rina Kusuma",
    "Budi Santoso",
    "PT Sinar Abadi",
    "Dina Permata",
    "Kantor Pajak Pratama",
    "Nadia Putri",
    "CV Maju Bersama",
)

# Relasi kemasan: menyebabkan tepat 2 produk bottleneck (Handuk Bordir max 8, Sajadah max 12)
PACKAGING_LINKS = [
    ("BJ-001", "BK-001", 1),  # Handuk Bordir -> Box Hampers (12 pcs)
    ("BJ-001", "BK-002", 1),  # Handuk Bordir -> Pita Satin (8 pcs -> bottleneck 8 paket)
    ("BJ-002", "BK-001", 1),  # Sajadah -> Box Hampers (12 pcs -> bottleneck 12 paket)
    ("BJ-002", "BK-003", 1),  # Sajadah -> Paper Bag (28 pcs)
]

# Jadwal stock_opname 2 tahun penuh: 23 audit bulanan historis (~tiap 30 hari dari H-705)
# + 3 audit terbaru (H-5, H-3, H-1) sesuai tampilan Figma FS.
# (sku, days_before_end, diff, reason, hour, minute)
OPNAME_SPEC = [
    ("BJ-001", 705, 0, "Audit awal tahun buku sesuai hasil hitung", 10, 15),
    ("BK-001", 675, -2, "2 box penyok akibat penumpukan rak akhir tahun", 11, 0),
    ("BJ-002", 645, 1, "1 pcs sajadah retur pembatalan COD belum tercatat", 14, 20),
    ("BK-002", 615, -1, "1 roll pita terpakai untuk sampel foto katalog Ramadan", 9, 45),
    ("BJ-003", 585, -2, "2 kartu ucapan rusak terkena lembap", 15, 10),
    ("BJ-004", 555, 0, "Audit bulanan pasca Lebaran sesuai hasil hitung", 10, 30),
    ("BK-003", 525, 2, "2 paper bag sisa event belum terinput kembali", 13, 15),
    ("BJ-005", 495, -1, "1 pouch cacat jahitan dipisahkan ke barang reject", 11, 40),
    ("BK-001", 465, -2, "2 box penyok saat pengiriman supplier", 10, 0),
    ("BJ-001", 435, 1, "1 handuk ditemukan di rak pengemasan", 14, 50),
    ("BJ-002", 405, 0, "Audit bulanan kuartal 3 sesuai hasil hitung", 9, 30),
    ("BK-002", 375, -1, "1 pita kusut tidak layak kirim", 16, 5),
    ("BJ-003", 345, 2, "2 kartu terselip di laci meja packing Nataru", 11, 20),
    ("BK-003", 315, -2, "2 paper bag robek saat penataan gudang awal tahun", 10, 45),
    ("BJ-004", 285, 1, "1 handuk mandi retur tukar warna belum dicatat", 13, 35),
    ("BJ-005", 255, 0, "Audit bulanan jelang puncak Lebaran sesuai hitung fisik", 10, 10),
    ("BJ-002", 225, -2, "2 sajadah terkirim sebagai bonus paket korporat", 15, 25),
    ("BK-001", 195, -1, "1 box hampers terkena tumpahan lem", 11, 15),
    ("BK-001", 145, -2, "2 box penyok saat pengiriman supplier", 10, 20),
    ("BJ-002", 115, 1, "1 pcs retur batal kirim belum dicatat", 14, 10),
    ("BK-002", 85, -1, "1 roll pita terpakai sampel foto produk", 11, 5),
    ("BK-003", 55, -1, "1 paper bag robek di rak penyimpanan", 15, 30),
    ("BJ-003", 28, 2, "2 kartu ditemukan di rak arsip hampers", 10, 45),
    ("BJ-004", 5, 0, "Sesuai hasil hitung", 11, 30),
    ("BJ-005", 3, 2, "Retur belum tercatat", 9, 0),
    ("BK-001", 1, -2, "2 box penyok saat penyimpanan", 10, 15),
]

RETAIL_CHANNELS = ("Shopee", "TikTok Shop", "Website")
RETAIL_CHANNEL_WEIGHTS = (0.53, 0.35, 0.12)

# Tanggal perkiraan Idulfitri 2025 (31 Mar 2025) & 2026 (20 Mar 2026) untuk pemodelan puncak hampers Ramadan
EID_DATES = (date(2025, 3, 31), date(2026, 3, 20))


def _annual_seasonality_multiplier(dt: datetime, day_idx: int, total_days: int, sku: str) -> float:
    """
    Hitung pengali permintaan harian realistis untuk bisnis hampers Indonesia (2 tahun):
    - Tren pertumbuhan YoY ringan (~0.88 di awal -> ~1.12 di akhir)
    - Puncak Ramadan & menjelang Idulfitri (H-28 s.d. H-2 sebelum Lebaran) + cool-down pasca Lebaran
    - Puncak Natal & Tahun Baru (10-31 Desember)
    - Twin-date campaign marketplace (9.9, 10.10, 11.11, 12.12)
    - Siklus gajian akhir bulan (tgl 25-27) & akhir pekan (Sabtu-Minggu)
    """
    d_date = dt.date()
    progress = day_idx / max(1, total_days - 1)
    growth_factor = 0.88 + 0.24 * progress  # pertumbuhan usaha bertahap selama 2 tahun

    # Gelombang musiman tahunan halus (puncak kuartal 1/4, sedikit landai kuartal 2/3)
    day_of_year = dt.timetuple().tm_yday
    annual_wave = 1.0 + 0.12 * math.cos(2.0 * math.pi * (day_of_year - 15) / 365.25)

    w = growth_factor * annual_wave

    # Efek Ramadan & Lebaran (puncak hampers sajadah, handuk bordir, dan kemasan)
    is_ramadan_focus = sku in ("BJ-001", "BJ-002", "BK-001", "BK-002", "BK-003", "BJ-003")
    for eid in EID_DATES:
        delta_days = (d_date - eid).days
        if -28 <= delta_days <= -3:
            # Puncak bertahap mendekati H-7 Lebaran
            intensity = 1.0 - abs(delta_days + 10) / 22.0
            peak_boost = 1.65 + 0.55 * max(0.0, intensity)
            w *= peak_boost if is_ramadan_focus else (1.35 + 0.25 * max(0.0, intensity))
        elif -2 <= delta_days <= 14:
            # Masa libur/cuti bersama pasca Lebaran (pengiriman melandai)
            w *= 0.72

    # Efek Natal & Tahun Baru (10-31 Desember)
    if d_date.month == 12 and 10 <= d_date.day <= 31:
        w *= 1.60 if sku in ("BJ-001", "BK-001", "BK-002", "BK-003", "BJ-003", "BJ-005") else 1.35

    # Efek Twin-Date Promo Marketplace (9.9, 10.10, 11.11, 12.12 +- 1 hari)
    if (d_date.month, d_date.day) in (
        (9, 8), (9, 9), (9, 10),
        (10, 9), (10, 10), (10, 11),
        (11, 10), (11, 11), (11, 12),
        (12, 11), (12, 12), (12, 13),
    ):
        w *= 1.45

    # Akhir pekan & siklus gajian
    if dt.weekday() in (5, 6):
        w *= 1.32
    if d_date.day in (25, 26, 27):
        w *= 1.25

    return w


def _distribute_total_across_days(
    total: int, n_days: int, weights: list[float], rng: random.Random
) -> list[int]:
    """Bagi total integer menjadi nilai harian >= 1 mengikuti bobot musiman."""
    if total < n_days:
        raise ValueError(f"total ({total}) must be >= n_days ({n_days})")
    base = [1] * n_days
    rem = total - n_days
    w_sum = sum(weights)
    raw = [rem * (w / w_sum) for w in weights]
    adds = [int(x) for x in raw]
    leftover = rem - sum(adds)
    order = sorted(range(n_days), key=lambda i: (raw[i] - adds[i], rng.random()), reverse=True)
    for idx in order[:leftover]:
        adds[idx] += 1
    return [b + a for b, a in zip(base, adds)]


def _split_day_into_orders(daily_qty: int, sku: str, day_idx: int, rng: random.Random) -> list[tuple[int, str, str]]:
    """
    Pecah permintaan harian menjadi transaksi order individual per kanal:
    - WhatsApp: pesanan jumlah besar (bulk order 4-10 pcs, lebih jarang)
    - Shopee / TikTok Shop / Website: order eceran granular (1-3 pcs, frekuensi tinggi)
    """
    orders: list[tuple[int, str, str]] = []
    remaining = daily_qty
    order_seq = 1

    if remaining >= 5 and rng.random() < 0.28:
        max_bulk = min(remaining, 10)
        bulk_qty = rng.randint(4, max_bulk)
        orders.append((bulk_qty, "WhatsApp", f"#WA-{day_idx + 1:03d}{order_seq}-{sku.replace('-', '')}"))
        remaining -= bulk_qty
        order_seq += 1

    prefix_map = {"Shopee": "SHP", "TikTok Shop": "TTS", "Website": "WEB"}
    while remaining > 0:
        qty = min(remaining, rng.choices([1, 2, 3], weights=[0.50, 0.35, 0.15], k=1)[0])
        ch = rng.choices(RETAIL_CHANNELS, weights=RETAIL_CHANNEL_WEIGHTS, k=1)[0]
        orders.append((qty, ch, f"#{prefix_map[ch]}-{day_idx + 1:03d}{order_seq}-{sku.replace('-', '')}"))
        remaining -= qty
        order_seq += 1

    return orders


def build_clean_simulation(anchor_dt: datetime, total_days: int) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Bangun data simulasi bersih berjangka total_days (default 730 hari / 2 tahun) dengan invarian akuntansi presisi."""
    rng = random.Random(RNG_SEED)
    start_day = anchor_dt.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=total_days - 1)
    early_days = total_days - 30
    late_start = total_days - 11

    noise_factors = [rng.uniform(0.86, 1.14) for _ in range(total_days)]

    items_rows = []
    movements_rows = []
    opname_rows = []

    opname_by_sku: dict[str, list[tuple[int, int, str, int, int]]] = {}
    for sku, days_before_end, diff, reason, hh, mm in OPNAME_SPEC:
        op_day = (total_days - 1) - days_before_end
        if op_day >= 0:
            opname_by_sku.setdefault(sku, []).append((op_day, diff, reason, hh, mm))

    for sku, name, category, unit, init_stock, min_stock, target_end, target_out_30d in ITEMS_SPEC:
        # Bobot harian berbasis musiman tahunan + akselerasi ringan 7 hari terakhir untuk BK-003 & BJ-003 (PB-05)
        item_weights = []
        for d in range(total_days):
            dt_d = start_day + timedelta(days=d)
            w = _annual_seasonality_multiplier(dt_d, d, total_days, sku) * noise_factors[d]
            if sku in ("BK-003", "BJ-003") and d >= total_days - 7:
                w *= 1.30
            item_weights.append(w)

        # Skalakan total unit periode awal proporsional terhadap rasio bobot musiman agar lonjakan Ramadan/Nataru nyata
        sum_w_early = sum(item_weights[:early_days])
        sum_w_last30 = sum(item_weights[early_days:])
        early_total_out = max(early_days, round(target_out_30d * (sum_w_early / sum_w_last30)))

        early_daily_out = _distribute_total_across_days(early_total_out, early_days, item_weights[:early_days], rng)
        last30_daily_out = _distribute_total_across_days(target_out_30d, 30, item_weights[early_days:], rng)
        daily_outs = early_daily_out + last30_daily_out

        stock = init_stock
        item_events: list[dict] = []
        op_days_map = {d: (diff, reason, hh, mm) for d, diff, reason, hh, mm in opname_by_sku.get(sku, [])}

        # Tahap A: Day 0 .. late_start - 1 (siklus keluar-masuk alami + opname bulanan 2 tahun)
        for d in range(late_start):
            dt_day = start_day + timedelta(days=d)
            # Pastikan stok tidak jatuh negatif bahkan jika hari ini ada opname minus
            op_reserve = abs(op_days_map[d][0]) if d in op_days_map and op_days_map[d][0] < 0 else 0
            min_needed_today = daily_outs[d] + op_reserve + max(4, int(min_stock * 0.45))
            if stock < min_needed_today:
                in_qty = max(min_stock, round(daily_outs[d] * rng.randint(8, 12)))
                stock += in_qty
                ts_in = (dt_day + timedelta(hours=8, minutes=rng.randint(0, 40))).isoformat()
                item_events.append({
                    "kind": "movement",
                    "dt": ts_in,
                    "po_year": dt_day.year,
                    "sku": sku,
                    "movement_type": "Stock-In",
                    "quantity": in_qty,
                    "channel": "Supplier",
                    "notes": "",  # diisi berurutan per tahun setelah semua item terkumpul
                    "resulting_stock": stock,
                })

            orders_today = _split_day_into_orders(daily_outs[d], sku, d, rng)
            for o_idx, (q, ch, note) in enumerate(orders_today):
                stock -= q
                hour_slot = 9 + min(11, o_idx * 2)
                ts_out = (dt_day + timedelta(hours=hour_slot, minutes=rng.randint(1, 58))).isoformat()
                item_events.append({
                    "kind": "movement",
                    "dt": ts_out,
                    "sku": sku,
                    "movement_type": "Stock-Out",
                    "quantity": q,
                    "channel": ch,
                    "notes": note,
                    "resulting_stock": stock,
                })

            if d in op_days_map:
                diff, reason, hh, mm = op_days_map[d]
                sys_s = stock
                act_s = sys_s + diff
                assert act_s >= 0, f"Opname negative stock for {sku} on day {d}: {act_s}"
                stock = act_s
                ts_op = (dt_day + timedelta(hours=hh, minutes=mm)).isoformat()
                item_events.append({
                    "kind": "opname",
                    "dt": ts_op,
                    "sku": sku,
                    "system_stock": sys_s,
                    "actual_stock": act_s,
                    "difference": diff,
                    "reason": reason,
                })

        # Tahap B: Penjadwalan PO akhir agar hari terakhir mendarat tepat di target_end
        rem_out_late = sum(daily_outs[late_start:])
        rem_op_diff = sum(op_days_map[d][0] for d in op_days_map if d >= late_start)
        needed_in_late = target_end - stock + rem_out_late - rem_op_diff

        while needed_in_late < 0:
            last_in_idx = max(
                (idx for idx, ev in enumerate(item_events) if ev["kind"] == "movement" and ev["movement_type"] == "Stock-In"),
                default=None,
            )
            if last_in_idx is None:
                delta_reduce = min(init_stock - 20, abs(needed_in_late) + 10)
                init_stock -= delta_reduce
                stock -= delta_reduce
                for ev in item_events:
                    if ev["kind"] == "movement":
                        ev["resulting_stock"] -= delta_reduce
                    else:
                        ev["system_stock"] -= delta_reduce
                        ev["actual_stock"] -= delta_reduce
                needed_in_late += delta_reduce
                break

            reduce_amt = min(item_events[last_in_idx]["quantity"] - 5, abs(needed_in_late) + 15)
            if reduce_amt <= 0:
                break
            item_events[last_in_idx]["quantity"] -= reduce_amt
            for ev in item_events[last_in_idx:]:
                if ev["kind"] == "movement":
                    ev["resulting_stock"] -= reduce_amt
                else:
                    ev["system_stock"] -= reduce_amt
                    ev["actual_stock"] -= reduce_amt
            stock -= reduce_amt
            needed_in_late += reduce_amt

        late_in_schedule: dict[int, int] = {}
        second_po_day = total_days - 5
        if needed_in_late > 0:
            if target_end > min_stock * 1.5 and needed_in_late >= 20:
                first_po = needed_in_late // 2
                second_po = needed_in_late - first_po
                late_in_schedule[late_start] = first_po
                late_in_schedule[second_po_day] = second_po
            else:
                late_in_schedule[late_start] = needed_in_late

        for d in range(late_start, total_days):
            dt_day = start_day + timedelta(days=d)
            planned_in = late_in_schedule.get(d, 0)
            if planned_in > 0:
                stock += planned_in
                ts_in = (dt_day + timedelta(hours=8, minutes=rng.randint(5, 35))).isoformat()
                item_events.append({
                    "kind": "movement",
                    "dt": ts_in,
                    "po_year": dt_day.year,
                    "sku": sku,
                    "movement_type": "Stock-In",
                    "quantity": planned_in,
                    "channel": "Supplier",
                    "notes": "",
                    "resulting_stock": stock,
                })

            if stock < daily_outs[d]:
                deficit = daily_outs[d] - stock
                future_days = sorted(k for k in late_in_schedule if k > d and late_in_schedule[k] > 0)
                pulled = 0
                for fk in future_days:
                    take = min(late_in_schedule[fk], deficit - pulled)
                    if take > 0:
                        late_in_schedule[fk] -= take
                        pulled += take
                    if pulled >= deficit:
                        break
                if pulled > 0:
                    stock += pulled
                    ts_em = (dt_day + timedelta(hours=8, minutes=5)).isoformat()
                    item_events.append({
                        "kind": "movement",
                        "dt": ts_em,
                        "po_year": dt_day.year,
                        "sku": sku,
                        "movement_type": "Stock-In",
                        "quantity": pulled,
                        "channel": "Supplier",
                        "notes": "",
                        "resulting_stock": stock,
                    })

            if d in op_days_map:
                diff, reason, hh, mm = op_days_map[d]
                sys_s = stock
                act_s = sys_s + diff
                stock = act_s
                ts_op = (dt_day + timedelta(hours=hh, minutes=mm)).isoformat()
                item_events.append({
                    "kind": "opname",
                    "dt": ts_op,
                    "sku": sku,
                    "system_stock": sys_s,
                    "actual_stock": act_s,
                    "difference": diff,
                    "reason": reason,
                })

            orders_today = _split_day_into_orders(daily_outs[d], sku, d, rng)
            for o_idx, (q, ch, note) in enumerate(orders_today):
                stock -= q
                assert stock >= 0, f"Negative stock encountered for {sku} on day {d}: {stock}"
                hour_slot = 11 + min(9, o_idx * 2)
                ts_out = (dt_day + timedelta(hours=hour_slot, minutes=rng.randint(1, 58))).isoformat()
                item_events.append({
                    "kind": "movement",
                    "dt": ts_out,
                    "sku": sku,
                    "movement_type": "Stock-Out",
                    "quantity": q,
                    "channel": ch,
                    "notes": note,
                    "resulting_stock": stock,
                })

        assert stock == target_end, f"Ending stock mismatch for {sku}: {stock} != {target_end}"

        sup_name, unit_p, _ = ITEM_FINANCE_META[sku]
        items_rows.append({
            "sku": sku,
            "name": name,
            "category": category,
            "unit": unit,
            "initial_stock": init_stock,
            "current_stock": stock,
            "min_stock": min_stock,
            "supplier_name": sup_name,
            "unit_price": unit_p,
            "created_at": (start_day + timedelta(hours=7, minutes=30)).isoformat(),
        })

        for ev in item_events:
            if ev["kind"] == "movement":
                movements_rows.append({
                    "sku": ev["sku"],
                    "movement_type": ev["movement_type"],
                    "quantity": ev["quantity"],
                    "channel": ev["channel"],
                    "notes": ev["notes"],
                    "resulting_stock": ev["resulting_stock"],
                    "created_at": ev["dt"],
                    "_po_year": ev.get("po_year"),
                })
            else:
                opname_rows.append({
                    "sku": ev["sku"],
                    "system_stock": ev["system_stock"],
                    "actual_stock": ev["actual_stock"],
                    "difference": ev["difference"],
                    "reason": ev["reason"],
                    "audited_at": ev["dt"],
                })

    # Urutkan kronologis lalu beri nomor PO dinamis per tahun (PO-2024-001, PO-2025-001, PO-2026-001, dst.)
    # Gunakan rng_meta terpisah agar urutan konsumsi RNG kuantitas stok sebelumnya tetap 100% identik.
    mov_df = pd.DataFrame(movements_rows).sort_values("created_at").reset_index(drop=True)
    rng_meta = random.Random(RNG_SEED + 1)
    po_seq_by_year: dict[int, int] = {}
    counterparties: list[str] = []
    unit_prices: list[int] = []
    total_prices: list[int] = []
    for idx, row in mov_df.iterrows():
        sku = row["sku"]
        qty = int(row["quantity"])
        sup_name, unit_p, cost_in = ITEM_FINANCE_META[sku]
        if row["movement_type"] == "Stock-In":
            yr = int(row["_po_year"])
            po_seq_by_year[yr] = po_seq_by_year.get(yr, 0) + 1
            mov_df.at[idx, "notes"] = f"PO-{yr}-{po_seq_by_year[yr]:03d}"
            cp = sup_name if rng_meta.random() < 0.85 else rng_meta.choice(ALT_SUPPLIERS)
            up = cost_in
        else:
            ch = row["channel"]
            if ch == "WhatsApp":
                cp = rng_meta.choice(WHATSAPP_BUYERS)
            elif ch == "Website":
                cp = "Pelanggan Website"
            else:
                cp = f"Pembeli {ch}"
            up = unit_p
        counterparties.append(cp)
        unit_prices.append(up)
        total_prices.append(qty * up)

    mov_df["counterparty"] = counterparties
    mov_df["unit_price"] = unit_prices
    mov_df["total_price"] = total_prices
    mov_df = mov_df.drop(columns=["_po_year"])[
        ["sku", "movement_type", "quantity", "channel", "counterparty", "unit_price", "total_price", "notes", "resulting_stock", "created_at"]
    ]

    pkg_rows = [
        {"finished_sku": fin, "packaging_sku": pkg, "qty_per_unit": qty}
        for fin, pkg, qty in PACKAGING_LINKS
    ]

    return (
        pd.DataFrame(items_rows),
        pd.DataFrame(pkg_rows),
        mov_df,
        pd.DataFrame(opname_rows).sort_values("audited_at").reset_index(drop=True),
    )


def inject_raw_anomalies(
    items_df: pd.DataFrame,
    pkg_df: pd.DataFrame,
    mov_df: pd.DataFrame,
    op_df: pd.DataFrame,
    anchor_dt: datetime,
    total_days: int,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame, dict]:
    """
    Sisipkan anomali data mentah realistis ke staging raw CSV agar tahap Data Wrangling
    (Assessing & Cleaning) teruji secara nyata sebelum seeding PostgreSQL Neon.
    """
    manifest: list[dict] = []
    anchor_str = anchor_dt.replace(hour=14, minute=0, second=0, microsecond=0).isoformat()

    items_copy = items_df.copy()
    items_copy.loc[0, "supplier_name"] = "  CV Tekstil Harmoni  "

    extra_items = pd.DataFrame([
        {
            "sku": " bj-001 ",
            "name": "  Handuk Bordir Duplikat  ",
            "category": "Barang Jadi",
            "unit": "pcs",
            "initial_stock": 10,
            "current_stock": 10,
            "min_stock": 30,
            "supplier_name": "CV Tekstil Harmoni",
            "unit_price": 20000,
            "created_at": anchor_str,
        },
        {
            "sku": "BJ-999",
            "name": "Item Uji Min Negatif",
            "category": "Barang Jadi",
            "unit": "pcs",
            "initial_stock": 20,
            "current_stock": 20,
            "min_stock": -5,
            "supplier_name": "Supplier Uji",
            "unit_price": 1000,
            "created_at": anchor_str,
        },
        {
            "sku": "BJ-998",
            "name": "Item Uji Harga Negatif",
            "category": "Barang Jadi",
            "unit": "pcs",
            "initial_stock": 10,
            "current_stock": 10,
            "min_stock": 5,
            "supplier_name": "Supplier Uji",
            "unit_price": -5000,
            "created_at": anchor_str,
        },
    ])
    manifest.extend([
        {"table": "items", "issue": "duplicate_sku_and_whitespace", "detail": "sku=' bj-001 ' menduplikasi BJ-001 & spasi supplier_name"},
        {"table": "items", "issue": "negative_min_stock", "detail": "sku='BJ-999' memiliki min_stock=-5"},
        {"table": "items", "issue": "negative_unit_price", "detail": "sku='BJ-998' memiliki unit_price=-5000"},
    ])
    raw_items = pd.concat([items_copy, extra_items], ignore_index=True)

    mov_copy = mov_df.copy()
    mov_copy.loc[0, "channel"] = "shopee "
    mov_copy.loc[1, "channel"] = "tiktok shop"
    bk1_idx = mov_copy.index[mov_copy["sku"] == "BK-001"][0]
    mov_copy.loc[bk1_idx, "sku"] = " bk-001 "

    dirty_movs = pd.DataFrame([
        {"sku": "BK-001", "movement_type": "Stock-Out", "quantity": 0, "channel": "Shopee", "counterparty": "Pembeli Shopee", "unit_price": 2000, "total_price": 0, "notes": "QTY-ZERO", "resulting_stock": 12, "created_at": anchor_str},
        {"sku": "BK-002", "movement_type": "Stock-In", "quantity": -10, "channel": "Supplier", "counterparty": "Toko ABC", "unit_price": 2000, "total_price": 0, "notes": "QTY-NEG", "resulting_stock": 8, "created_at": anchor_str},
        {"sku": "BJ-001", "movement_type": "Stock-Out", "quantity": 3, "channel": "Tokopedia", "counterparty": "Pembeli Tokopedia", "unit_price": 20000, "total_price": 60000, "notes": "INVALID-CH", "resulting_stock": 81, "created_at": anchor_str},
        {"sku": "BJ-002", "movement_type": "Adjustment", "quantity": 5, "channel": "Website", "counterparty": "Pelanggan Website", "unit_price": 35000, "total_price": 175000, "notes": "INVALID-TYPE", "resulting_stock": 23, "created_at": anchor_str},
        {"sku": "UNKNOWN-99", "movement_type": "Stock-Out", "quantity": 2, "channel": "Shopee", "counterparty": "Pembeli Shopee", "unit_price": 1000, "total_price": 2000, "notes": "ORPHAN-FK", "resulting_stock": 0, "created_at": anchor_str},
        {"sku": "BK-001", "movement_type": "Stock-Out", "quantity": 999, "channel": "Shopee", "counterparty": "Pembeli Shopee", "unit_price": 2000, "total_price": 1998000, "notes": "OVER-STOCK", "resulting_stock": 0, "created_at": anchor_str},
        {"sku": "BJ-004", "movement_type": "Stock-Out", "quantity": 2, "channel": "WhatsApp", "counterparty": "Aldi Irawan", "unit_price": 45000, "total_price": 90000, "notes": "NULL-TS", "resulting_stock": 118, "created_at": ""},
        {"sku": "BJ-001", "movement_type": "Stock-Out", "quantity": 2, "channel": "Shopee", "counterparty": "Pembeli Shopee", "unit_price": -500, "total_price": -1000, "notes": "PRICE-NEG", "resulting_stock": 82, "created_at": anchor_str},
    ])
    manifest.extend([
        {"table": "stock_movements", "issue": "channel_and_sku_whitespace_casing", "count": 3},
        {"table": "stock_movements", "issue": "quantity_zero_or_negative", "count": 2},
        {"table": "stock_movements", "issue": "invalid_channel_tokopedia", "count": 1},
        {"table": "stock_movements", "issue": "invalid_movement_type_adjustment", "count": 1},
        {"table": "stock_movements", "issue": "orphan_sku_unknown", "count": 1},
        {"table": "stock_movements", "issue": "stock_out_exceeds_available", "count": 1},
        {"table": "stock_movements", "issue": "missing_timestamp", "count": 1},
        {"table": "stock_movements", "issue": "negative_price", "count": 1},
    ])
    raw_movs = pd.concat([mov_copy, dirty_movs], ignore_index=True)

    dirty_op = pd.DataFrame([
        {
            "sku": "BJ-001",
            "system_stock": 84,
            "actual_stock": 80,
            "difference": -4,
            "reason": "   ",
            "audited_at": anchor_str,
        },
        {
            "sku": "BJ-003",
            "system_stock": 55,
            "actual_stock": 57,
            "difference": 99,
            "reason": "Uji audit selisih tidak sinkron",
            "audited_at": anchor_str,
        },
    ])
    manifest.extend([
        {"table": "stock_opname", "issue": "blank_reason", "count": 1},
        {"table": "stock_opname", "issue": "difference_formula_mismatch", "count": 1},
    ])
    raw_op = pd.concat([op_df, dirty_op], ignore_index=True)

    summary = {
        "anchor_date_wib": anchor_dt.strftime("%Y-%m-%d"),
        "simulation_days": total_days,
        "rng_seed": RNG_SEED,
        "data_classification": "SIMULATED_SYNTHETIC (Non-confidential Firaza prototype)",
        "injected_anomalies": manifest,
    }
    return raw_items, pkg_df.copy(), raw_movs, raw_op, summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Firaza simulated raw dataset (Opsi 1: 8 SKU x 730 days).")
    parser.add_argument(
        "--days",
        type=int,
        default=DEFAULT_SIMULATION_DAYS,
        help=f"Jumlah hari historis simulasi (wajib >= {MIN_SIMULATION_DAYS}). Default: {DEFAULT_SIMULATION_DAYS}.",
    )
    parser.add_argument(
        "--anchor-date",
        type=str,
        default=None,
        help="Tanggal akhir simulasi (YYYY-MM-DD, WIB). Default: tanggal hari ini WIB.",
    )
    args = parser.parse_args()

    if args.days < MIN_SIMULATION_DAYS:
        raise SystemExit(f"--days minimal {MIN_SIMULATION_DAYS} hari agar window 30 hari & split train/test valid.")

    if args.anchor_date:
        anchor_dt = datetime.strptime(args.anchor_date, "%Y-%m-%d").replace(tzinfo=WIB_TZ, hour=18)
    else:
        anchor_dt = datetime.now(WIB_TZ)

    DATA_RAW_DIR.mkdir(parents=True, exist_ok=True)
    clean_items, clean_pkg, clean_movs, clean_op = build_clean_simulation(anchor_dt, args.days)
    raw_items, raw_pkg, raw_movs, raw_op, manifest = inject_raw_anomalies(
        clean_items, clean_pkg, clean_movs, clean_op, anchor_dt, args.days
    )

    raw_items.to_csv(DATA_RAW_DIR / "raw_items.csv", index=False)
    raw_pkg.to_csv(DATA_RAW_DIR / "raw_packaging_map.csv", index=False)
    raw_movs.to_csv(DATA_RAW_DIR / "raw_stock_movements.csv", index=False)
    raw_op.to_csv(DATA_RAW_DIR / "raw_stock_opname.csv", index=False)
    (DATA_RAW_DIR / "anomaly_manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    print(
        f"Generated raw {args.days}-day Firaza simulation (anchor={manifest['anchor_date_wib']}) -> {DATA_RAW_DIR}\n"
        f"  raw_items={len(raw_items)}, raw_packaging_map={len(raw_pkg)}, "
        f"raw_stock_movements={len(raw_movs)}, raw_stock_opname={len(raw_op)}"
    )


if __name__ == "__main__":
    main()
