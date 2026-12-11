/**
 * Pencarian produk toleran salah ketik ringan (FR-8) di atas D1/SQLite.
 *
 * Pendekatan (keputusan D-11): nama disimpan ternormalisasi; kandidat
 * katalog toko diambil sebagai kolom ringan (id, nama, barcode) lalu
 * diberi skor di aplikasi — substring persis skor tertinggi, kemiripan
 * trigram (Dice) menangkap salah ketik ringan seperti huruf tertukar
 * ("indomei" -> "Indomie"). Portabel di D1 dan shim test, tanpa FTS5.
 * Untuk katalog UMKM (ratusan–ribuan produk) ini jauh di bawah 100 ms.
 */

export function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function trigrams(value: string): Set<string> {
  const padded = `  ${value} `;
  const grams = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) grams.add(padded.slice(i, i + 3));
  return grams;
}

/** Kemiripan trigram Dice 0..1 antara dua string ternormalisasi. */
export function trigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ga = trigrams(a);
  const gb = trigrams(b);
  let shared = 0;
  for (const gram of ga) if (gb.has(gram)) shared++;
  return (2 * shared) / (ga.size + gb.size);
}

/**
 * Skor kecocokan query terhadap nama produk ternormalisasi + barcode.
 * 0 berarti tidak cocok. Setiap kata query harus cocok (substring atau
 * mirip trigram) supaya pencarian multi-kata tetap presisi.
 */
export function searchScore(query: string, nameNormalized: string, barcode: string | null): number {
  const q = normalizeName(query);
  if (!q) return 1;
  if (barcode && barcode.toLowerCase() === q.replace(/ /g, "")) return 100;
  if (nameNormalized === q) return 90;
  if (nameNormalized.startsWith(q)) return 80;
  if (nameNormalized.includes(q)) return 70;

  const queryWords = q.split(" ");
  const nameWords = nameNormalized.split(" ");
  let total = 0;
  for (const word of queryWords) {
    let best = 0;
    for (const candidate of nameWords) {
      if (candidate.startsWith(word)) best = Math.max(best, 60);
      else if (candidate.includes(word)) best = Math.max(best, 50);
      else if (word.length >= 3) {
        const similarity = trigramSimilarity(word, candidate);
        // Ambang 0,35: satu huruf tertukar/hilang pada kata >=4 huruf lolos,
        // kata yang benar-benar berbeda (kopi vs susu) tidak.
        if (similarity >= 0.35) best = Math.max(best, Math.round(similarity * 45));
      }
    }
    if (barcode && barcode.toLowerCase().includes(word)) best = Math.max(best, 65);
    if (best === 0) return 0;
    total += best;
  }
  return total / queryWords.length;
}
