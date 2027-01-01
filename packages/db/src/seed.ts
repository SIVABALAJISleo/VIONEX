import crypto from 'node:crypto';
import { pool, withTransaction } from './index.js';

async function seed() {
  console.log('[DB] Seeding HYPER STREAM initial legal & public-domain catalog...');

  await withTransaction(async (client) => {
    // 1. Default Tenant
    const tenantRes = await client.query(
      `INSERT INTO tenants (slug, name, custom_domain, branding_json)
       VALUES ('hyper-stream', 'HYPER STREAM', 'hyperstream.in', '{"primaryColor":"#E50914","parent":"HYPER TECHNOLOGIES"}'::jsonb)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`
    );
    const tenantId = tenantRes.rows[0].id;

    // 2. Demo Admin & Partner Users (Argon2id/scrypt-ready placeholder hash for demo; real auth hashes via argon2)
    const adminHash = crypto.createHash('sha256').update('HyperAdmin@2026').digest('hex');
    const adminRes = await client.query(
      `INSERT INTO users (tenant_id, email, password_hash, role, is_age_verified, referral_code)
       VALUES ($1, 'admin@hyperstream.in', $2, 'SUPER_ADMIN', true, 'HYPERADMIN')
       ON CONFLICT (tenant_id, email) DO UPDATE SET role = 'SUPER_ADMIN'
       RETURNING id`,
      [tenantId, adminHash]
    );
    const adminId = adminRes.rows[0].id;

    // 3. Partner Record
    const partnerRes = await client.query(
      `INSERT INTO partners (tenant_id, user_id, legal_name, partner_type, kyc_status, payout_upi_id)
       VALUES ($1, $2, 'HYPER ORIGINALS & PUBLIC ARCHIVE', 'INDIE_STUDIO', 'VERIFIED', 'hyper@upi')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [tenantId, adminId]
    );
    const partnerId = partnerRes.rows[0]?.id;
    if (!partnerId) return;

    // 4. Rights Agreement (Public Domain & Creative Commons)
    const agreementHash = crypto
      .createHash('sha256')
      .update('PUBLIC_DOMAIN_BLENDER_OPEN_MOVIES_2026')
      .digest('hex');

    const agreementRes = await client.query(
      `INSERT INTO rights_agreements (
        partner_id, agreement_type, provenance_tag, rev_share_bps,
        territories, valid_from, signed_ip, signed_hash, proof_file_url, status
      ) VALUES (
        $1, 'NON_EXCLUSIVE_REVSHARE', 'CREATIVE_COMMONS', 6000,
        ARRAY['IN','GLOBAL'], NOW(), '127.0.0.1', $2,
        'https://studio.blender.org/films/', 'ACTIVE'
      ) RETURNING id`,
      [partnerId, agreementHash]
    );
    const agreementId = agreementRes.rows[0].id;

    // 5. Legal Public-Domain / Creative Commons Titles (16:9 Cinema + 9:16 Micro-Drama)
    const titles = [
      {
        slug: 'big-buck-bunny',
        title: 'Big Buck Bunny (4K Remastered)',
        synopsis: 'A large and lovable rabbit deals with three tiny bullies in this Creative Commons animated classic.',
        type: 'MOVIE',
        format: 'LANDSCAPE',
        age_rating: 'U',
        language: 'en',
        genres: ['Animation', 'Comedy', 'Family'],
        access_tier: 'FREE_AVOD',
        coin_cost: 0,
      },
      {
        slug: 'sintel-open-fantasy',
        title: 'Sintel: The Dragon Quest',
        synopsis: 'A lonely young woman searches for a baby dragon she befriended in a sweeping fantasy short.',
        type: 'SHORT',
        format: 'LANDSCAPE',
        age_rating: 'U/A 13+',
        language: 'en',
        genres: ['Fantasy', 'Adventure'],
        access_tier: 'FREE_AVOD',
        coin_cost: 0,
      },
      {
        slug: 'midnight-chai-microdrama',
        title: 'Midnight Chai: Mumbai Hustle',
        synopsis: 'A 9:16 vertical micro-drama following two startup founders navigating a 48-hour funding deadline.',
        type: 'MICRO_DRAMA',
        format: 'VERTICAL',
        age_rating: 'U/A 13+',
        language: 'hi',
        genres: ['Drama', 'Startup', 'Thriller'],
        access_tier: 'COIN_UNLOCK',
        coin_cost: 5,
      },
    ];

    for (const t of titles) {
      const tRes = await client.query(
        `INSERT INTO titles (
          tenant_id, partner_id, rights_agreement_id, slug, title, synopsis,
          type, format, age_rating, language, genres, access_tier, coin_cost, status, published_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PUBLISHED', NOW())
        ON CONFLICT (tenant_id, slug) DO NOTHING
        RETURNING id`,
        [
          tenantId,
          partnerId,
          agreementId,
          t.slug,
          t.title,
          t.synopsis,
          t.type,
          t.format,
          t.age_rating,
          t.language,
          t.genres,
          t.access_tier,
          t.coin_cost,
        ]
      );

      if (tRes.rows[0]) {
        const titleId = tRes.rows[0].id;
        await client.query(
          `INSERT INTO episodes (title_id, episode_number, name, duration_sec, is_free_preview, coin_cost, has_captions)
           VALUES ($1, 1, $2, 120, true, 0, true)`,
          [titleId, `${t.title} — Episode 1`]
        );
      }
    }
  });

  console.log('[DB] Seed completed.');
  await pool.end();
}

seed().catch((err) => {
  console.error('[DB] Seed failed:', err);
  process.exit(1);
});
