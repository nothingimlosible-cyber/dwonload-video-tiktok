const axios = require('axios');

const TG = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;

// Alamat Mini App
const APP_URL = 'https://dwonload-video-tiktok.vercel.app/';

// Pilihan donasi (dalam Telegram Stars)
const JUMLAH_DONASI = [25, 50, 100, 250];

const api = (metode, data) =>
  axios.post(`${TG}/${metode}`, data).catch((e) => {
    console.error(metode, e.response ? JSON.stringify(e.response.data) : e.message);
  });

// Bahasa mengikuti bahasa Telegram pengguna (id = Indonesia, selain itu English)
const bahasa = (u) => (((u && u.language_code) || 'id').toLowerCase().indexOf('id') === 0 ? 'id' : 'en');
const tx = (u, id, en) => (bahasa(u) === 'id' ? id : en);

// Tombol di bawah video:
// baris 1 = masuk Mini App (Audio MP3 / Slide & HD), baris 2 = Donasi
const tombolVideo = (u, link, privat) => {
  const donasi = [{ text: tx(u, '☕ Donasi', '☕ Donate'), callback_data: 'donasi' }];
  if (!privat) return { inline_keyboard: [donasi] }; // tombol Mini App hanya untuk chat pribadi
  const q = encodeURIComponent(link || '');
  const buka = (mode) => (q.length < 900 ? APP_URL + '?u=' + q + '&m=' + mode : APP_URL);
  return {
    inline_keyboard: [
      [
        { text: '🎵 Audio (MP3)', web_app: { url: buka('audio') } },
        { text: '🖼️ Slide / HD', web_app: { url: buka('hd') } }
      ],
      donasi
    ]
  };
};

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(200).send('Gunakan POST');
  }

  const upd = req.body || {};

  // 1. Konfirmasi sebelum pembayaran Stars diproses
  if (upd.pre_checkout_query) {
    await api('answerPreCheckoutQuery', { pre_checkout_query_id: upd.pre_checkout_query.id, ok: true });
    return res.status(200).send('ok');
  }

  // 2. Tombol Donasi
  if (upd.callback_query) {
    const cq = upd.callback_query;
    const chatId = cq.message && cq.message.chat && cq.message.chat.id;
    const u = cq.from;
    await api('answerCallbackQuery', { callback_query_id: cq.id });

    if (chatId && cq.data === 'donasi') {
      await api('sendMessage', {
        chat_id: chatId,
        text: tx(u, '☕ Terima kasih mau berdonasi! Pilih jumlah (Telegram Stars):', '☕ Thank you for donating! Choose an amount (Telegram Stars):'),
        reply_markup: { inline_keyboard: [JUMLAH_DONASI.map((n) => ({ text: '⭐ ' + n, callback_data: 'd_' + n }))] }
      });
    } else if (chatId && cq.data && cq.data.indexOf('d_') === 0) {
      const n = parseInt(cq.data.slice(2), 10);
      if (JUMLAH_DONASI.indexOf(n) !== -1) {
        await api('sendInvoice', {
          chat_id: chatId,
          title: tx(u, 'Donasi', 'Donation'),
          description: tx(u, 'Dukungan sukarela untuk bot ini. Terima kasih!', 'A voluntary donation to support this bot. Thank you!'),
          payload: 'donasi_' + n,
          provider_token: '',
          currency: 'XTR',
          prices: [{ label: tx(u, 'Donasi', 'Donation'), amount: n }]
        });
      }
    }
    return res.status(200).send('ok');
  }

  const message = upd.message;

  // 3. Pembayaran berhasil
  if (message && message.successful_payment) {
    await api('sendMessage', {
      chat_id: message.chat.id,
      text: tx(message.from, '❤️ Terima kasih banyak atas donasimu!', '❤️ Thank you so much for your donation!')
    });
    return res.status(200).send('ok');
  }

  if (message && message.text) {
    const chatId = message.chat.id;
    const text = message.text;
    const u = message.from;
    const privat = message.chat.type === 'private';

    // Bantuan pembayaran (wajib ada untuk bot yang menerima Stars)
    if (text.startsWith('/paysupport')) {
      await api('sendMessage', {
        chat_id: chatId,
        text: tx(u, 'Donasi bersifat sukarela. Jika ada masalah pembayaran, balas pesan ini dengan penjelasanmu kepada pemilik bot.',
                    'Donations are voluntary. If you have a payment problem, reply here and describe it to the bot owner.')
      });
      return res.status(200).send('ok');
    }

    // Sambutan saat pengguna tekan Start
    if (text.startsWith('/start')) {
      await api('sendMessage', {
        chat_id: chatId,
        text: tx(u,
          '👋 Halo! Kirim link video TikTok ke sini, nanti aku unduhkan tanpa watermark.\n\nAtau buka aplikasinya lewat tombol di bawah 👇',
          '👋 Hi! Send a TikTok video link here and I will download it without watermark.\n\nOr open the app with the button below 👇'),
        reply_markup: { inline_keyboard: [[{ text: '📲 Open App', web_app: { url: APP_URL } }]] }
      });
      return res.status(200).send('ok');
    }

    if (text.includes('tiktok.com') || text.includes('instagram.com')) {
      try {
        // Ambil hanya link-nya dari pesan, lalu minta data ke API TikWM
        const cocok = text.match(/https?:\/\/\S*(?:tiktok|instagram)\.com\S*/i);
        const link = cocok ? cocok[0] : text.trim();
        const response = await axios.get(
          `https://www.tikwm.com/api/?url=${encodeURIComponent(link)}`
        );
        const data = response.data.data;

        if (data) {
          const videoUrl = data.play || data.url;
          await api('sendVideo', {
            chat_id: chatId,
            video: videoUrl,
            caption: tx(u, '✅ Video Berhasil Diunduh!', '✅ Video downloaded!'),
            reply_markup: tombolVideo(u, link, privat)
          });
        } else {
          await api('sendMessage', {
            chat_id: chatId,
            text: tx(u, '❌ Video tidak ditemukan. Pastikan link-nya benar.', '❌ Video not found. Please check the link.')
          });
        }
      } catch (error) {
        console.error(error.message);
      }
    }
  }

  res.status(200).send('ok');
};
