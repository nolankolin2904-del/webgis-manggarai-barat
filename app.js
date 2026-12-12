// ---------- Pencarian desa dan kecamatan ----------

function cariLokasi() {
    const input = document.getElementById('cari-lokasi');
    const kataKunci = input.value.trim().toLowerCase();

    if (!kataKunci) {
        alert('Masukkan nama desa atau kecamatan.');
        return;
    }

    let ditemukan = false;

    // Cari nama desa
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

    // Cari nama kecamatan
    kecamatanLayer.eachLayer((layer) => {
        const a = layer.feature.properties;
        const namaKecamatan = String(
            a[KONFIG.kolomKecamatan] || ''
        ).toLowerCase();

        if (namaKecamatan === kataKunci) {
            map.fitBounds(layer.getBounds(), {
                padding: [30, 30]
            });
            layer.openPopup();
            ditemukan = true;
        }
    });

    if (!ditemukan) {
        alert('Desa atau kecamatan tidak ditemukan.');
    }
}

document.getElementById('tombol-cari')
    .addEventListener('click', cariLokasi);

document.getElementById('cari-lokasi')
    .addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            cariLokasi();
        }
    });
