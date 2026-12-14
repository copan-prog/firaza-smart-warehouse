-- 1. Tabel Master Items (Produk / Kemasan)
CREATE TABLE items (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    sku VARCHAR(50) NOT NULL UNIQUE,
    nama_item VARCHAR(150) NOT NULL,
    tipe_item ENUM('produk', 'kemasan') NOT NULL DEFAULT 'produk',
    satuan VARCHAR(30) NOT NULL COMMENT 'Contoh: pcs, box, botol, pack',
    harga_satuan DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    stok_saat_ini INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 2. Tabel Relasi Produk & Kemasan (product_packaging_map)
CREATE TABLE product_packaging_map (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT UNSIGNED NOT NULL,
    packaging_id BIGINT UNSIGNED NOT NULL,
    qty_per_product DECIMAL(10, 2) NOT NULL DEFAULT 1.00 COMMENT 'Jumlah kemasan per 1 unit produk',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_ppm_product FOREIGN KEY (product_id) REFERENCES items(id) ON DELETE CASCADE,
    CONSTRAINT fk_ppm_packaging FOREIGN KEY (packaging_id) REFERENCES items(id) ON DELETE RESTRICT,
    UNIQUE KEY uq_product_packaging (product_id, packaging_id)
);

-- 3. Tabel Pergerakan Stok (stock_movements)
CREATE TABLE stock_movements (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    item_id BIGINT UNSIGNED NOT NULL,
    tipe_transaksi ENUM('IN', 'OUT', 'ADJUSTMENT') NOT NULL,
    kanal VARCHAR(50) NULL COMMENT 'Contoh: Shopee, Tokopedia, Offline, Gudang, Supplier',
    qty INT NOT NULL,
    harga_satuan DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    total_harga DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    referensi_kode VARCHAR(100) NULL COMMENT 'Nomor PO, Invoice, atau Resi',
    catatan TEXT NULL,
    tanggal_transaksi DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT fk_sm_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE RESTRICT
);

-- 4. Tabel Header Stock Opname (stock_opname)
CREATE TABLE stock_opname (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    kode_opname VARCHAR(50) NOT NULL UNIQUE,
    tanggal_opname DATE NOT NULL,
    status ENUM('DRAFT', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    catatan TEXT NULL,
    created_by VARCHAR(100) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 5. Tabel Detail Item Stock Opname (stock_opname_details)
CREATE TABLE stock_opname_details (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    stock_opname_id BIGINT UNSIGNED NOT NULL,
    item_id BIGINT UNSIGNED NOT NULL,
    stok_sistem INT NOT NULL DEFAULT 0,
    stok_fisik INT NOT NULL DEFAULT 0,
    selisih INT GENERATED ALWAYS AS (stok_fisik - stok_sistem) STORED,
    keterangan VARCHAR(255) NULL,
    
    CONSTRAINT fk_sod_opname FOREIGN KEY (stock_opname_id) REFERENCES stock_opname(id) ON DELETE CASCADE,
    CONSTRAINT fk_sod_item FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE RESTRICT
);