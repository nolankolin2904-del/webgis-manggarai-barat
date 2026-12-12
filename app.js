'use strict';

// ==================================================
// 1. PETA DASAR
// ==================================================

const map = L.map('map').setView([-8.65, 120.15], 10);

const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);

L.control.scale({ imperial: false }).addTo(map);


// ==================================================
// 2. KONFIGURASI DATA
// ==================================================

const KONFIG = {
    fileKecamatan: 'kecamatan.geojson',
    fileDesa: 'desa.geojson',
    kolomKecamatan: 'nama_kecamatan',
    kolomDesa: 'nama_desa',
    kolomLuas: 'luas_ha',
    sumberData: 'Batas wilayah: Kabupaten Manggarai Barat, diolah di QGIS dan PostGIS'
};


// ==================================================
// 3. VARIABEL LAYER
// ==================================================

let desaLayer = null;
let kecamatanLayer = null;

let fasilitasLayer = L.layerGroup();
let lokasiLayer = L.layerGroup();

let fasilitasSudahDimuat = false;
let fasilitasSedangDimuat = false;


// ==================================================
// 4. FUNGSI MEMUAT GEOJSON
// ==================================================

async function ambilGeoJSON(url) {
    const respons = await fetch(url);

    if (!respons.ok) {
        throw new Error(`${url} tidak dapat dimuat (HTTP ${respons.status}).`);
    }

    try {
        return await respons.json();
    } catch {
        throw new Error(`${url} bukan JSON yang valid.`);
    }
}

async function ambilDataKesehatan() {
    try {
        const respons = await fetch('data_kesehatan.json');

        if (!respons.ok) {
            throw new Error('Data kesehatan gagal dimuat.');
        }

        const hasil = await respons.json();

        console.log('Data Kesehatan Ibu dan Anak:', hasil);

        return hasil;

    } catch (galat) {
        console.error('Kesalahan data kesehatan:', galat);
        return null;
    }
}

function tampilkanTabelKesehatan(data) {
    const wadah = document.getElementById('tabel-kesehatan');

    if (!data || !Array.isArray(data.data)) {
        wadah.textContent = 'Data kesehatan tidak tersedia.';
        return;
    }

    let totalHamil = 0;
    let totalMenyusui = 0;
    let totalStunting = 0;

    data.data.forEach(item => {
        totalHamil += Number(item.ibu_hamil) || 0;
        totalMenyusui += Number(item.ibu_menyusui) || 0;
        totalStunting += Number(item.balita_stunting) || 0;
    });

    let html = `
        <div class="area-scroll-kesehatan">
            <table class="tabel-kesehatan">
                <thead>
                    <tr>
                        <th>Kecamatan</th>
                        <th>Ibu Hamil</th>
                        <th>Ibu Menyusui</th>
                        <th>Balita Stunting</th>
                    </tr>
                </thead>
                <tbody>
    `;

    data.data.forEach(item => {
        html += `
            <tr>
                <td>${esc(item.kecamatan)}</td>
                <td>${item.ibu_hamil ?? 'Belum tersedia'}</td>
                <td>${item.ibu_menyusui ?? 'Belum tersedia'}</td>
                <td>${item.balita_stunting ?? 'Belum tersedia'}</td>
            </tr>
        `;
    });

    html += `
                </tbody>
                <tfoot>
                    <tr>
                        <th>JUMLAH</th>
                        <th>${fmt.format(totalHamil)}</th>
                        <th>${fmt.format(totalMenyusui)}</th>
                        <th>${fmt.format(totalStunting)}</th>
                    </tr>
                </tfoot>
            </table>
        </div>

        <p class="sumber-kesehatan">
            Sumber ibu hamil dan ibu menyusui: BPS Kabupaten Manggarai Barat,
            Kabupaten Manggarai Barat Dalam Angka 2025.
            Data tahun 2024, bersumber dari Dinas Kesehatan Kabupaten Manggarai Barat.
            <br>
            Sumber balita stunting: LPPD Kabupaten Manggarai Barat Tahun 2022,
            Tabel 2.3.9.
        </p>
    `;

    wadah.innerHTML = html;
}

function periksaData(fc, nama, kolomWajib) {
    const sah = fc &&
        fc.type === 'FeatureCollection' &&
        Array.isArray(fc.features);

    if (!sah || fc.features.length === 0) {
        throw new Error(`${nama}: berkas bukan FeatureCollection atau tidak berisi objek.`);
    }

    const atribut = fc.features[0].properties || {};
    const hilang = kolomWajib.filter((k) => !(k in atribut));

    if (hilang.length > 0) {
        throw new Error(
            `${nama}: kolom ${hilang.join(', ')} tidak ada. ` +
            `Kolom yang ada: ${Object.keys(atribut).join(', ')}.`
        );
    }
}


function periksaKoordinat(layer, nama) {
    const b = layer.getBounds();

    const wajar = b.isValid() &&
        Math.abs(b.getNorth()) <= 90 &&
        Math.abs(b.getSouth()) <= 90 &&
        Math.abs(b.getEast()) <= 180 &&
        Math.abs(b.getWest()) <= 180;

    if (!wajar) {
        throw new Error(
            `${nama}: koordinat di luar rentang derajat. ` +
            'Kemungkinan berkas diekspor bukan dalam EPSG:4326.'
        );
    }
}


// ==================================================
// 5. PESAN DAN PENANGANAN GALAT
// ==================================================

function tampilkanGalat(err) {
    console.error(err);

    const kotak = document.getElementById('pesan');

    if (kotak) {
        let teks = `Data tidak dapat ditampilkan. Rincian: ${err.message} `;

        if (location.protocol === 'file:') {
            teks += 'Halaman dibuka lewat file://. Jalankan lewat server lokal.';
        }

        kotak.textContent = teks;
        kotak.hidden = false;
    }

    const ringkasan = document.getElementById('ringkasan');

    if (ringkasan) {
        ringkasan.textContent = 'Data belum dapat ditampilkan.';
    }
}


function tampilkanPesan(teks) {
    const kotak = document.getElementById('pesan');

    if (kotak) {
        kotak.textContent = teks;
        kotak.hidden = false;
    }
}


// ==================================================
// 6. KELAS LUAS DESA
// ==================================================

const KELAS = [
    {
        nama: 'Kecil',
        rentang: '< 100 ha',
        maks: 100,
        warna: '#FFFFB2'
    },
    {
        nama: 'Sedang',
        rentang: '100 - 300 ha',
        maks: 300,
        warna: '#FECC5C'
    },
    {
        nama: 'Luas',
        rentang: '300 - 1000 ha',
        maks: 1000,
        warna: '#FD8D3C'
    },
    {
        nama: 'Sangat luas',
        rentang: '> 1000 ha',
        maks: Infinity,
        warna: '#E31A1C'
    }
];

const KELAS_KOSONG = {
    nama: 'Tanpa data',
    rentang: 'luas tidak terbaca',
    warna: '#CCCCCC'
};

let kecamatanAktif = '';

const fmt = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2
});


function ambilLuas(atribut) {
    return parseFloat(atribut[KONFIG.kolomLuas]);
}


function kelasLuas(luas) {
    return KELAS.find((k) => luas <= k.maks) || KELAS_KOSONG;
}


function gayaDesa(feature) {
    const a = feature.properties;

    const aktif =
        kecamatanAktif === '' ||
        a[KONFIG.kolomKecamatan] === kecamatanAktif;

    return {
        fillColor: kelasLuas(ambilLuas(a)).warna,
        fillOpacity: aktif ? 0.8 : 0.12,
        color: '#8A8A8A',
        weight: 0.8,
        opacity: aktif ? 1 : 0.35
    };
}


const GAYA_KECAMATAN = {
    fill: false,
    color: '#5C3A21',
    weight: 2.5
};


// ==================================================
// 7. FUNGSI POPUP DAN INTERAKSI DESA
// ==================================================

function esc(teks) {
    const ganti = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };

    return String(teks ?? '').replace(/[&<>"']/g, (c) => ganti[c]);
}


function isiPopup(a) {
    const luas = ambilLuas(a);

    const teksLuas = Number.isNaN(luas)
        ? 'tidak tersedia'
        : `${fmt.format(luas)} ha`;

    return `<strong>${esc(a[KONFIG.kolomDesa])}</strong><br>` +
        `Kecamatan: ${esc(a[KONFIG.kolomKecamatan])}<br>` +
        `Luas: ${teksLuas}<br>` +
        `Kelas: ${esc(kelasLuas(luas).nama)}`;
}


function saatMouseMasuk(e) {
    e.target.setStyle({
        weight: 3,
        color: '#1F3A5F'
    });

    e.target.bringToFront();
    kecamatanLayer.bringToFront();
}


function saatMouseKeluar(e) {
    desaLayer.resetStyle(e.target);
}


function padaSetiapDesa(feature, layer) {
    const a = feature.properties;

    layer.bindTooltip(
        esc(a[KONFIG.kolomDesa]),
        { sticky: true }
    );

    layer.bindPopup(isiPopup(a));

    layer.on({
        mouseover: saatMouseMasuk,
        mouseout: saatMouseKeluar
    });
}


function padaSetiapKecamatan(feature, layer) {
    layer.bindTooltip(
        esc(feature.properties[KONFIG.kolomKecamatan]),
        {
            permanent: true,
            direction: 'center',
            className: 'label-kecamatan'
        }
    );
}


// ==================================================
// 8. LEGENDA PETA
// ==================================================
// ==================================================
// LEGENDA FASILITAS KESEHATAN
// ==================================================

function buatLegendaFasilitas() {
    const legenda = L.control({
        position: 'bottomleft'
    });

    legenda.onAdd = function () {
        const kotak = L.DomUtil.create(
            'div',
            'legenda legenda-fasilitas'
        );

        kotak.innerHTML =
            '<strong>Fasilitas Kesehatan</strong>' +
            '<div><span style="color:#dc3545">●</span> Rumah Sakit</div>' +
            '<div><span style="color:#198754">●</span> Apotek</div>' +
            '<div><span style="color:#0d6efd">●</span> Klinik</div>';

        return kotak;
    };

    legenda.addTo(map);
}

// ==================================================
// 9. KONTROL LAYER PETA
// ==================================================

function buatKontrolLayer() {
    L.control.layers(
        {
            'OpenStreetMap': osm,
            'Tanpa peta dasar': L.layerGroup()
        },
        {
            'Desa (kelas luas)': desaLayer,
            'Batas kecamatan': kecamatanLayer,
            'Fasilitas kesehatan': fasilitasLayer,
            'Lokasi saya': lokasiLayer
        },
        {
            collapsed: false
        }
    ).addTo(map);
}


// ==================================================
// 10. RINGKASAN LUAS DESA
// ==================================================

function perbaruiRingkasan() {
    const hitung = KELAS.map(() => 0);

    let jumlah = 0;
    let total = 0;

    desaLayer.eachLayer((layer) => {
        const a = layer.feature.properties;

        if (
            kecamatanAktif !== '' &&
            a[KONFIG.kolomKecamatan] !== kecamatanAktif
        ) return;

        const luas = ambilLuas(a);

        jumlah += 1;

        if (!Number.isNaN(luas)) {
            total += luas;
        }

        const urutan = KELAS.indexOf(kelasLuas(luas));

        if (urutan >= 0) {
            hitung[urutan] += 1;
        }
    });

    const judul = kecamatanAktif === ''
        ? 'Seluruh kabupaten'
        : `Kecamatan ${kecamatanAktif}`;

    const perKelas = KELAS.map(
        (k, i) => `${k.nama} ${hitung[i]}`
    ).join(', ');

    document.getElementById('ringkasan').textContent =
        `${judul}: ${jumlah} desa, total luas ${fmt.format(total)} ha. ` +
        `Per kelas: ${perKelas}.`;
}


// ==================================================
// 11. FILTER KECAMATAN
// ==================================================

function pilihKecamatan(nama) {
    kecamatanAktif = nama;

    desaLayer.setStyle(gayaDesa);

    if (nama === '') {
      map.fitBounds(kecamatanLayer.getBounds(), {
    padding: [35, 35],
    maxZoom: 11
});
    } else {
        kecamatanLayer.eachLayer((layer) => {
            if (
                layer.feature.properties[KONFIG.kolomKecamatan] === nama
            ) {
                map.fitBounds(layer.getBounds(), {
                    padding: [20, 20]
                });
            }
        });
    }

    perbaruiRingkasan();
}


function isiPilihanKecamatan() {
    const pilih = document.getElementById('pilih-kecamatan');
    const daftar = [];

    kecamatanLayer.eachLayer((layer) => {
        daftar.push(
            layer.feature.properties[KONFIG.kolomKecamatan]
        );
    });

    daftar.sort((a, b) => a.localeCompare(b, 'id'));

    daftar.forEach((nama) => {
        const opsi = document.createElement('option');

        opsi.value = nama;
        opsi.textContent = nama;

        pilih.appendChild(opsi);
    });

    pilih.addEventListener('change', () => {
        pilihKecamatan(pilih.value);
    });
}


// ==================================================
// 12. PENCARIAN DESA DAN KECAMATAN
// ==================================================

function cariLokasi() {
    const input = document.getElementById('cari-lokasi');
    const kataKunci = input.value.trim().toLowerCase();

    if (!kataKunci) {
        alert('Masukkan nama desa atau kecamatan.');
        return;
    }

    let ditemukan = false;

    desaLayer.eachLayer((layer) => {
        const a = layer.feature.properties;

        const namaDesa = String(
            a[KONFIG.kolomDesa] || ''
        ).toLowerCase();

        if (namaDesa === kataKunci) {
            map.fitBounds(layer.getBounds(), {
                padding: [30, 30]
            });

            layer.openPopup();
            ditemukan = true;
        }
    });

    if (ditemukan) return;

    kecamatanLayer.eachLayer((layer) => {
        const a = layer.feature.properties;

        const namaKecamatan = String(
            a[KONFIG.kolomKecamatan] || ''
        ).toLowerCase();

        if (namaKecamatan === kataKunci) {
            map.fitBounds(layer.getBounds(), {
                padding: [30, 30]
            });

            ditemukan = true;
        }
    });

    if (!ditemukan) {
        alert('Desa atau kecamatan tidak ditemukan.');
    }
}


// ==================================================
// 13. PRAKTIKUM 13: GEOLOCATION
// ==================================================

function tampilkanLokasiSaya() {
    if (!navigator.geolocation) {
        tampilkanPesan('Browser tidak mendukung fitur lokasi.');
        return;
    }

    tampilkanPesan('Sedang mengambil lokasi Anda. Mohon izinkan akses lokasi.');

    navigator.geolocation.getCurrentPosition(
        function (posisi) {
            const lintang = posisi.coords.latitude;
            const bujur = posisi.coords.longitude;
            const akurasi = posisi.coords.accuracy;

            lokasiLayer.clearLayers();

            const titik = L.marker([lintang, bujur])
                .bindPopup(
                    '<strong>Lokasi Saya</strong><br>' +
                    `Lintang: ${lintang.toFixed(6)}<br>` +
                    `Bujur: ${bujur.toFixed(6)}<br>` +
                    `Akurasi: sekitar ${Math.round(akurasi)} meter`
                );

            const lingkaran = L.circle([lintang, bujur], {
                radius: akurasi,
                color: '#2874A6',
                fillColor: '#2874A6',
                fillOpacity: 0.15
            });

            lokasiLayer.addLayer(lingkaran);
            lokasiLayer.addLayer(titik);
            lokasiLayer.addTo(map);

            map.setView([lintang, bujur], 15);
            titik.openPopup();

            tampilkanPesan('Lokasi Anda berhasil ditampilkan.');
        },

        function (galat) {
            let pesan = 'Lokasi tidak dapat diperoleh.';

            if (galat.code === 1) {
                pesan = 'Akses lokasi ditolak. Silakan izinkan lokasi pada browser.';
            } else if (galat.code === 2) {
                pesan = 'Informasi lokasi tidak tersedia.';
            } else if (galat.code === 3) {
                pesan = 'Waktu pengambilan lokasi habis. Silakan coba kembali.';
            }

            tampilkanPesan(pesan);
        },

        {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0
        }
    );
}


// ==================================================
// 14. PRAKTIKUM 13: FASILITAS KESEHATAN DARI GEOJSON
// ==================================================

async function tampilkanFasilitasKesehatan() {
    if (fasilitasSedangDimuat) {
        tampilkanPesan('Data fasilitas kesehatan sedang dimuat.');
        return;
    }

    if (fasilitasSudahDimuat) {
        if (map.hasLayer(fasilitasLayer)) {
            map.removeLayer(fasilitasLayer);
            tampilkanPesan('Fasilitas kesehatan disembunyikan.');
        } else {
            fasilitasLayer.addTo(map);
            tampilkanPesan('Fasilitas kesehatan ditampilkan.');
        }
        return;
    }

    fasilitasSedangDimuat = true;
    tampilkanPesan('Sedang memuat data fasilitas kesehatan...');

    try {
        const data = await ambilGeoJSON(
            'fasilitas_kesehatan_manggarai_barat.geojson'
        );

        periksaData(
            data,
            'Fasilitas kesehatan',
            ['nama_fasilitas', 'jenis_fasilitas', 'lokasi']
        );

        fasilitasLayer.clearLayers();

        let jumlah = 0;

        data.features.forEach((feature) => {
            const a = feature.properties || {};

            if (
                !feature.geometry ||
                feature.geometry.type !== 'Point'
            ) {
                return;
            }

            const koordinat = feature.geometry.coordinates;

            if (
                !Array.isArray(koordinat) ||
                koordinat.length < 2
            ) {
                return;
            }

            const bujur = Number(koordinat[0]);
            const lintang = Number(koordinat[1]);

            if (
                !Number.isFinite(lintang) ||
                !Number.isFinite(bujur) ||
                Math.abs(lintang) > 90 ||
                Math.abs(bujur) > 180
            ) {
                return;
            }

            const nama = a.nama_fasilitas || 'Tanpa nama';
            const jenis = String(a.jenis_fasilitas || '').toLowerCase();
            const lokasi = a.lokasi || 'Lokasi tidak tersedia';

            let kelasIkon = 'ikon-klinik';
            let simbol = '🏥';
            let jenisTampil = a.jenis_fasilitas || 'Klinik';

            if (jenis.includes('rumah sakit')) {
                kelasIkon = 'ikon-rumah-sakit';
                simbol = '🏥';
                jenisTampil = 'Rumah Sakit';
            } else if (jenis.includes('apotek')) {
                kelasIkon = 'ikon-apotek';
                simbol = '💊';
                jenisTampil = 'Apotek';
            } else if (jenis.includes('klinik')) {
                kelasIkon = 'ikon-klinik';
                simbol = '⚕️';
            }

            const ikon = L.divIcon({
                className: 'ikon-fasilitas-wrapper',
                html:
                    `<div class="ikon-fasilitas ${kelasIkon}">` +
                    `<span>${simbol}</span>` +
                    `</div>`,
                iconSize: [38, 38],
                iconAnchor: [19, 38],
                popupAnchor: [0, -35]
            });

            const marker = L.marker(
                [lintang, bujur],
                { icon: ikon }
            );

            marker.bindPopup(
                `<strong>${esc(nama)}</strong><br>` +
                `Jenis: ${esc(jenisTampil)}<br>` +
                `Lokasi: ${esc(lokasi)}`
            );

            fasilitasLayer.addLayer(marker);
            jumlah++;
        });

        fasilitasLayer.addTo(map);
        fasilitasSudahDimuat = true;

        tampilkanPesan(
            `Berhasil menampilkan ${jumlah} fasilitas kesehatan ` +
            'dari data GeoJSON milik Anda.'
        );

    } catch (galat) {
        console.error('Gagal memuat fasilitas kesehatan:', galat);

        tampilkanPesan(
            'Data fasilitas kesehatan gagal dimuat. ' +
            'Pastikan file GeoJSON berada satu folder dengan index.html.'
        );

    } finally {
        fasilitasSedangDimuat = false;
    }
}


// ==================================================
// 15. PRAKTIKUM 13: GEOCODING / PENCARIAN ALAMAT
// ==================================================

async function cariAlamat() {
    const input = document.getElementById('cari-alamat');
    const kataKunci = input.value.trim();

    if (!kataKunci) {
        alert('Masukkan nama tempat atau alamat yang ingin dicari.');
        return;
    }

    tampilkanPesan('Sedang mencari alamat. Mohon tunggu.');

    try {
        const parameter = new URLSearchParams({
            q: kataKunci,
            format: 'jsonv2',
            limit: '1',
            countrycodes: 'id',
            'accept-language': 'id'
        });

        const url = 'https://nominatim.openstreetmap.org/search?' +
            parameter.toString();

        const respons = await fetch(url);

        if (!respons.ok) {
            throw new Error(`Server geocoding memberikan HTTP ${respons.status}.`);
        }

        const hasil = await respons.json();

        if (!hasil || hasil.length === 0) {
            tampilkanPesan('Alamat atau tempat tidak ditemukan.');
            return;
        }

        const tempat = hasil[0];

        const lintang = parseFloat(tempat.lat);
        const bujur = parseFloat(tempat.lon);

        if (!Number.isFinite(lintang) || !Number.isFinite(bujur)) {
            throw new Error('Koordinat hasil pencarian tidak valid.');
        }

        const marker = L.marker([lintang, bujur]);

        marker.bindPopup(
            `<strong>${esc(tempat.display_name)}</strong><br>` +
            'Hasil pencarian dari Nominatim OpenStreetMap.'
        );

        lokasiLayer.clearLayers();
        lokasiLayer.addLayer(marker);
        lokasiLayer.addTo(map);

        map.setView([lintang, bujur], 16);
        marker.openPopup();

        tampilkanPesan('Alamat berhasil ditemukan.');

    } catch (galat) {
        console.error('Geocoding gagal:', galat);

        tampilkanPesan(
            'Pencarian alamat gagal. Periksa koneksi internet dan coba kembali.'
        );
    }
}


// ==================================================
// 16. MEMULAI PEMUATAN DATA UTAMA
// ==================================================


        async function mulai() {
    try {
        const [dataKec, dataDesa] = await Promise.all([
            ambilGeoJSON(KONFIG.fileKecamatan),
            ambilGeoJSON(KONFIG.fileDesa)
        ]);

        const dataKesehatan = await ambilDataKesehatan();

        console.log('Data kesehatan berhasil dibaca:', dataKesehatan);

        tampilkanTabelKesehatan(dataKesehatan);

        periksaData(
            dataKec,
            'Kecamatan',
            [KONFIG.kolomKecamatan]
        );

        periksaData(
            dataDesa,
            'Desa',
            [
                KONFIG.kolomDesa,
                KONFIG.kolomKecamatan,
                KONFIG.kolomLuas
            ]
        );

        desaLayer = L.geoJSON(dataDesa, {
            style: gayaDesa,
            onEachFeature: padaSetiapDesa
        });

        kecamatanLayer = L.geoJSON(dataKec, {
            style: GAYA_KECAMATAN,
            onEachFeature: padaSetiapKecamatan,
            interactive: false
        });

        periksaKoordinat(desaLayer, 'Desa');
        periksaKoordinat(kecamatanLayer, 'Kecamatan');

        desaLayer.addTo(map);
        kecamatanLayer.addTo(map);

        map.fitBounds(kecamatanLayer.getBounds(), {
            padding: [20, 20]
        });

        map.attributionControl.addAttribution(KONFIG.sumberData);

        buatLegendaFasilitas();
        buatKontrolLayer();
        isiPilihanKecamatan();
        perbaruiRingkasan();

    } catch (err) {
        tampilkanGalat(err);
    }
}


// ==================================================
// 17. EVENT LISTENER TOMBOL
// ==================================================

document.getElementById('tombol-cari')
    .addEventListener('click', cariLokasi);

document.getElementById('cari-lokasi')
    .addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            cariLokasi();
        }
    });

document.getElementById('tombol-lokasi')
    .addEventListener('click', tampilkanLokasiSaya);

document.getElementById('tombol-fasilitas')
    .addEventListener('click', tampilkanFasilitasKesehatan);

document.getElementById('tombol-alamat')
    .addEventListener('click', cariAlamat);

    document.getElementById('tombol-rute')
    .addEventListener('click', tampilkanRute);

document.getElementById('cari-alamat')
    .addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            cariAlamat();
        }
    });


// ==================================================
// 18. JALANKAN APLIKASI
// ==================================================

// ==================================================
// PRAKTIKUM 14: PENCARIAN LOKASI DAN RUTE KENDARAAN
// ==================================================

let layerRute = L.layerGroup().addTo(map);

async function cariKoordinatRute(namaLokasi) {
    const parameter = new URLSearchParams({
        q: namaLokasi + ', Manggarai Barat, Nusa Tenggara Timur, Indonesia',
        format: 'jsonv2',
        limit: '1',
        countrycodes: 'id',
        'accept-language': 'id'
    });

    const url =
        'https://nominatim.openstreetmap.org/search?' +
        parameter.toString();

    const respons = await fetch(url);

    if (!respons.ok) {
        throw new Error('Pencarian lokasi gagal.');
    }

    const hasil = await respons.json();

    if (!hasil.length) {
        throw new Error('Lokasi tidak ditemukan: ' + namaLokasi);
    }

    return {
        lat: Number(hasil[0].lat),
        lon: Number(hasil[0].lon),
        nama: hasil[0].display_name
    };
}


async function tampilkanRute() {
    const awal = document.getElementById('lokasi-awal').value.trim();
    const tujuan = document.getElementById('lokasi-tujuan').value.trim();
    const info = document.getElementById('info-rute');

    if (!awal || !tujuan) {
        info.textContent = 'Masukkan lokasi awal dan lokasi tujuan.';
        return;
    }

    const tombol = document.getElementById('tombol-rute');
    tombol.disabled = true;
    info.textContent = 'Sedang mencari lokasi dan menghitung rute...';

    try {
        // Cari koordinat lokasi awal
        const koordinatAwal = await cariKoordinatRute(awal);

        // Beri jeda agar tidak membebani layanan geocoding
        await new Promise(resolve => setTimeout(resolve, 1100));

        // Cari koordinat lokasi tujuan
        const koordinatTujuan = await cariKoordinatRute(tujuan);

        const url =
            'https://router.project-osrm.org/route/v1/driving/' +
            `${koordinatAwal.lon},${koordinatAwal.lat};` +
            `${koordinatTujuan.lon},${koordinatTujuan.lat}` +
            '?overview=full&geometries=geojson';

        const respons = await fetch(url);

        if (!respons.ok) {
            throw new Error('Layanan rute tidak dapat diakses.');
        }

        const data = await respons.json();

        if (data.code !== 'Ok' || !data.routes.length) {
            throw new Error('Rute kendaraan tidak ditemukan.');
        }

        const rute = data.routes[0];

        // Bersihkan rute sebelumnya
        layerRute.clearLayers();

        // Gambar garis rute
       // Gambar garis tepi putih
const garisLuar = L.geoJSON(rute.geometry, {
    style: {
        color: '#ffffff',
        weight: 11,
        opacity: 1
    }
});

// Gambar garis rute biru
const garis = L.geoJSON(rute.geometry, {
    style: {
        color: '#0033cc',
        weight: 7,
        opacity: 1
    }
});

layerRute.addLayer(garisLuar);


        layerRute.addLayer(garis);

        // Penanda lokasi awal
        const markerAwal = L.marker([
            koordinatAwal.lat,
            koordinatAwal.lon
        ]).bindPopup(
            '<strong>Lokasi Awal</strong><br>' +
            esc(koordinatAwal.nama)
        );

        // Penanda lokasi tujuan
        const markerTujuan = L.marker([
            koordinatTujuan.lat,
            koordinatTujuan.lon
        ]).bindPopup(
            '<strong>Lokasi Tujuan</strong><br>' +
            esc(koordinatTujuan.nama)
        );

        layerRute.addLayer(markerAwal);
        layerRute.addLayer(markerTujuan);

        // Sesuaikan tampilan peta dengan jalur perjalanan
        map.fitBounds(garis.getBounds(), {
            padding: [40, 40]
        });

        // Hitung jarak dan waktu
        const jarakKm = rute.distance / 1000;
        const waktuMenit = Math.round(rute.duration / 60);

        const jam = Math.floor(waktuMenit / 60);
        const menit = waktuMenit % 60;

        let waktuTeks = '';

        if (jam > 0) {
            waktuTeks += jam + ' jam ';
        }

        waktuTeks += menit + ' menit';

        info.textContent =
            'Jarak: ' + jarakKm.toFixed(2) + ' km | ' +
            'Estimasi waktu: ' + waktuTeks;

        markerAwal.openPopup();

    } catch (galat) {
        console.error('Kesalahan rute:', galat);
        info.textContent = galat.message;

    } finally {
        tombol.disabled = false;
    }
}

mulai();