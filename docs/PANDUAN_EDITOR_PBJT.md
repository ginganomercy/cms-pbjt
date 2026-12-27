# Panduan Operasional CMS PBJT (Directus)

Dokumen ini menjadi panduan praktis bagi tim pengelola website **Politeknik Baja Tegal** (`1–3 orang`) untuk memperbarui konten, gambar per halaman, galeri foto, dokumen PDF, dan informasi PMB melalui **`https://cms.pbjt.ac.id/admin`** tanpa coding.

---

## 1. Alur Kerja Aman (`Draft` vs `Published`)

Website `https://pbjt.ac.id` adalah situs statis cepat di Cloudflare Pages yang terhubung otomatis dengan Directus:

- **`Draft (Simpan Sementara)`**: Artikel/halaman disimpan di CMS saja. **Tidak memicu rebuild** Cloudflare Pages dan **tidak muncul** di website publik.
- **`Published (Tayang di Web)`**: Saat Anda menekan **Save** dengan status `Published`, Directus otomatis mengirim sinyal ke Cloudflare Pages. Dalam ±1–2 menit, website publik diperbarui otomatis.
- **`Archived (Arsip)`**: Menyembunyikan konten lama dari website publik tanpa menghapus datanya dari database CMS.

> [!IMPORTANT]
> **Aturan Emas SEO:** Jangan ubah kolom **`slug`** pada halaman, berita, atau profil dosen yang sudah pernah tayang (`published`), karena mengubah `slug` akan memutus tautan yang sudah terindeks di Google.

---

## 2. Peta Menu CMS: Ingin Edit Apa → Buka Menu Mana?

| Bagian Website | Menu di Directus Studio | Yang Bisa Diubah |
|---|---|---|
| **Pengumuman Berjalan, Logo, Hero Beranda, Alamat Footer** | **Pengaturan Global & Beranda** (`site_settings`) | Nyala/mati ticker, teks badge & ticker, logo header/footer, foto latar Hero Beranda, alamat & kontak |
| **Info PMB, Brosur, Link WA, Jadwal Gelombang** | **Pengaturan PMB** (`pmb_settings`) | Tahun ajaran, poster depan/belakang (WebP & PNG), PDF panduan, poin ringkasan, link daftar/WA, 4 gelombang |
| **Rincian Biaya Kuliah (`/biaya-perkuliahan`)** | **Rincian Biaya Kuliah** (`biaya_kuliah`) | Urutan kartu, judul biaya, nominal, subteks, highlight warna biru |
| **Berita & Pengumuman (`/berita`)** | **Berita & Pengumuman** (`posts`) | Judul, tanggal, kategori, penulis, gambar utama, isi artikel, + **Galeri Foto Tambahan (`gallery`)** |
| **Halaman Website & Gambar per Halaman** (`/internasional`, `/galeri-training`, `/mikrotik-academy`, `/bem`, `/hmti`, `/tentang-pbjt`, `/profil-...`, `/struktur-...`, `/beasiswa-kip-kuliah`, dll.) | **Halaman & Gambar Website** (`pages`) | Judul, subjudul, gambar banner (`hero_image`), gambar utama (`featured_image`), konten teks, **Gambar Halaman (`media_items`)**, dan **Lampiran PDF (`document_items`)** |
| **Direktori & Profil Dosen (`/dosen`)** | **Direktori Dosen** (`dosen`) | Urutan, nama, jabatan, program studi, foto profil, biodata |
| **Fasilitas Kampus (`/fasilitas`)** | **Fasilitas Kampus** (`fasilitas`) | Nama, lokasi, kapasitas, gambar utama, deskripsi, + **Galeri Foto Tambahan (`gallery`)** |
| **Kegiatan UKM (`/kegiatan-ukm`)** | **Kegiatan UKM** (`kegiatan_ukm`) | Nama UKM, tanggal kegiatan, gambar utama, berita kegiatan, + **Galeri Foto Tambahan (`gallery`)** |
| **Daftar 9 UKM di Menu & Beranda** | **Profil UKM & Ormawa** (`ukm_profil`) | Urutan, nama, logo resmi UKM |
| **4 Halaman Program Studi (`/d3-teknik-*`)** | **Program Studi (D3)** (`prodi`) | Nama, logo, sertifikat akreditasi, deskripsi, visi, misi, tujuan, prospek karir |
| **File PDF RPS & Modul Praktikum** | **Dokumen RPS & Modul** (`dokumen_akademik`) | Pilih prodi, pilih `RPS` atau `Modul`, pilih Ganjil/Genap & Semester, upload file PDF |
| **Halaman Sertifikat Akreditasi (`/akreditasi`)** | **Sertifikat Akreditasi** (`akreditasi_items`) | Judul, kategori Institusi/Prodi, peringkat, nomor SK, masa berlaku, gambar sertifikat |
| **Direktur, Wakil Direktur, BAAK, BAUK, Tim KIP** | **Struktur Pimpinan & Biro** (`struktur_pimpinan`) | Kelompok (`pimpinan`/`baak`/`bauk`/`kip_tim`), jabatan, nama, bidang, foto profil |

---

## 3. Cara Memasukkan Gambar Sesuai Halaman (`Pages`)

1. Buka menu **Halaman & Gambar Website** (`Pages`) → klik halaman yang ingin diubah (misalnya `Galeri Training`, `MikroTik Academy`, `Struktur Organisasi`, `BEM`, atau `Internasional`).
2. Gulir ke bagian **Gambar Utama, Banner, & Galeri Khusus Halaman Ini**:
   - **`Hero Image`**: Opsional untuk banner lebar di bagian paling atas halaman.
   - **`Featured Image`**: Gambar utama di bagian atas isi artikel/halaman.
   - **`Media Items` (Galeri / Bagan / Sertifikat khusus halaman)**: Klik **Create New** → pilih file gambar → pilih **`Slot Type`**:
     - `Galeri Foto (Grid + Lightbox)` → tampil sebagai galeri foto rapi yang bisa diklik perbesar.
     - `Bagan / Diagram Resmi` → tampil di bagian diagram/bagan (seperti 2 bagan pada *Struktur Organisasi*).
     - `Sertifikat / Piagam` → tampil proporsi vertikal `3:4` untuk piagam/sertifikat.
     - `Banner Tambahan / Slider` → tampil di bagian banner lebar `16:9`.
     - `Logo Mitra / Kerjasama` → logo mitra.
   - Isi **Title**, **Caption**, dan **Urutan** (`1, 2, 3...`), lalu klik **Save** di sudut kanan atas.

### Cara Menyisipkan Foto di Tengah Paragraf
- Pada editor teks (**Content**), arahkan kursor ke baris yang diinginkan → klik ikon **Image** di toolbar editor → unggah atau pilih gambar dari Media Library. Sistem otomatis memperbaiki alamat gambar agar tampil aman di `pbjt.ac.id`.

---

## 4. Rekomendasi Ukuran & Format File Media

| Jenis Media | Format Disarankan | Ukuran Ideal | Batas Maksimal Upload |
|---|---|---|---|
| **Poster PMB (Depan/Belakang)** | `.webp` (utama) + `.png` (master unduh) | Lebar `1200–1600 px` | `32 MB` *(disarankan `< 2 MB` agar loading cepat)* |
| **Banner Hero Halaman** | `.webp` atau `.jpg` | `1600 × 900 px` (16:9) | `< 1.5 MB` |
| **Foto Galeri / Berita / Fasilitas** | `.webp` atau `.jpg` | `1200 × 900 px` (4:3) | `< 1 MB` |
| **Foto Profil Dosen / Pimpinan** | `.webp` | Rasio `3:4` atau `1:1`, wajah di atas | `< 500 KB` |
| **Dokumen PDF (Panduan / RPS / Modul)** | `.pdf` | Siap cetak A4 | `< 15 MB` |
