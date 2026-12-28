# iBox Stock Management & Inventory Monitoring Dashboard

Website **Stock Management & Inventory Monitoring Dashboard** bergaya modern Apple / Weather Tracker untuk memonitor persediaan **iBox Lippo Plaza Kendari (`X089`)**, toko-toko dalam satu area (`X148` Lippo Plaza Buton, `X235` Ruko AH Nasution Kendari), serta Distribution Center (`BI42` DC Kendari, `BI07` DC Makassar).

Data persediaan dan penjualan disinkronkan secara read-only langsung dari Google Sheets **`Dashboard 2`** (sheet **`Stock`** dan **`Data Sales`**), dilengkapi widget cuaca lokal real-time via **Open-Meteo API**.

## Fitur Utama

1. **Dashboard (Main Overview)**
   - 6 Summary KPI Cards: Total SKU, Total Stock (Main Store), Total Sales (Daily / MTD / Monthly), Average DOS (Main Store only), Shortage Products, dan Stockout Products.
   - **Stock Health Overview**: Distribusi Healthy Stock, Low Stock, Shortage, Stockout, dan Overstock.
   - **Stock vs Sales Trend**: Grafik interaktif pergerakan persediaan & penjualan dengan filter periode dan kategori.
   - **DOS Monitoring**: Distribusi Critical / Low / Healthy / High DOS per kategori produk (iPhone, iPad, MacBook, Apple Watch, Accessories) dengan ambang batas yang dapat dikonfigurasi.
   - **Real-Time Local Weather Widget** (Open-Meteo): Suhu aktual, kondisi, High/Low, kurva tren suhu per jam, prakiraan 7 hari, presipitasi, sunrise/sunset, dan weather alerts dinamis sesuai lokasi toko (`Asia/Makassar` WITA).
   - **Priority Stock Alerts**: Daftar produk kritis diurutkan berdasarkan tingkat urgensi.

2. **Stock Monitoring (DOS & Stock Monitoring)**
   - Formula transparan `DOS = Current Stock / Average Daily Sales` dengan lookback historis yang dapat dikonfigurasi.
   - Menampilkan `N/A` bila Average Daily Sales = 0 atau tidak tersedia.
   - Progress bar DOS, sort DOS terendah, filter kategori/status/risiko stockout, detail produk, dan Export Excel (`.xlsx`) / CSV.

3. **Best Selling (Top 10 Device & Top 10 Accessories Terpisah)**
   - **Top 10 Device** (iPhone, iPad, MacBook, Apple Watch) dan **Top 10 Accessories** ditampilkan dalam dua card terpisah berdasarkan penjualan aktual toko utama (`X089`), dengan filter Daily, Weekly, dan Monthly.

4. **Stock Rotation & Replenishment**
   - Mengelompokkan **Stockout Products**, **Shortage & Low DOS**, dan **Overstock Products** lengkap dengan Required Stock, Shortage Qty, ketersediaan aktual toko area/DC, serta rekomendasi aksi (`Request from DC`, `Request from Other Store`, `Replenishment Required`, `Stock Rotation`).

5. **Stock Request (Inter-Store & DC Transfer)**
   - Toggle `Store to Store`, `Store to DC`, dan `DC to Store`.
   - Tabel perbandingan `Store / DC Name | Stock | Sales | DOS` yang menampilkan `N/A` untuk Sales & DOS toko lain dan DC.
   - Form **Create Stock Request** dan **Request History** dengan status `Pending`, `Approved`, `Rejected`, `Completed`.

6. **Store & DC**
   - Pemisahan jelas antara Main Store (`X089`), Other Stores (`X148`, `X235`), dan Distribution Centers (`BI42`, `BI07`), grafik perbandingan stok, dan Cross-Location Inventory Matrix.

7. **Settings**
   - Konfigurasi penuh ambang batas DOS (Critical, Low, Target, Overstock), jendela historis Average Daily Sales, lokasi cuaca (pencarian kota + preset Indonesia), interval auto-refresh, dan sumber Google Sheets.

## Sumber Data & Auto-Refresh

- `data/sheets.json` — Snapshot data `Stock` dan `Data Sales` dari Google Sheets **`Dashboard 2`** (kolom PII pelanggan seperti email, nomor HP, dan IMEI otomatis disaring).
- Di browser, aplikasi mendukung **live fetch** langsung dari Google Sheets serta fallback otomatis ke `data/sheets.json`.
- `.github/workflows/refresh-data.yml` memperbarui `data/sheets.json` secara otomatis setiap 30 menit melalui GitHub Actions.

## Menjalankan Lokal & Pengujian

```bash
# Sinkronisasi data terbaru dari Google Sheets Dashboard 2
node scripts/sync-sheets.mjs

# Jalankan unit test aturan bisnis (14 Business Rules)
node --test tests/engine.test.mjs

# Jalankan server lokal untuk preview
python3 -m http.server 8080
```
