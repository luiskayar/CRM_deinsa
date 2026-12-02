// ============================================================================
//  DESACTIVADO — Migración a Supabase
// ----------------------------------------------------------------------------
//  El acceso a datos del servidor ahora usa lib/supabase-admin.ts
//  (supabaseAdmin). Este archivo se conserva comentado por si se necesita
//  consultar la configuración antigua de Firebase durante la migración de
//  datos. Se puede borrar una vez confirmado que todo funciona en Supabase.
// ============================================================================

// import * as admin from 'firebase-admin';
//
// if (!admin.apps.length) {
//   admin.initializeApp({
//     credential: admin.credential.cert({
//       projectId: process.env.FIREBASE_PROJECT_ID,
//       clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
//       privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
//     }),
//   });
// }
//
// export const adminDb = admin.firestore();

export {};
