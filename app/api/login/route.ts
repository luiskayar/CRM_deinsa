import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { SignJWT } from "jose";
import bcrypt from "bcryptjs";

export async function POST(req: Request) {
  try {
    const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(',')[0].trim() || "127.0.0.1";
    const dispositivo = req.headers.get("user-agent") || "Navegador_Desconocido";
    const huellaDigital = `${ip}-${dispositivo}`.replace(/[^a-zA-Z0-9.:]/g, "_");

    // Estado de bloqueo por huella ip-dispositivo (tabla intentos_login).
    const { data: intentoRow } = await supabaseAdmin
      .from("intentos_login")
      .select("intentos, bloqueado_hasta")
      .eq("id", huellaDigital)
      .maybeSingle();

    let intentos = intentoRow?.intentos || 0;
    const bloqueadoHasta = intentoRow?.bloqueado_hasta || 0;

    if (bloqueadoHasta && Date.now() < Number(bloqueadoHasta)) {
      return NextResponse.json({ error: "Demasiados intentos fallidos. Bloqueado por 15 minutos." }, { status: 429 });
    }

    const { usuario, password } = await req.json();

    let usuarioValido = false;
    let rol = "visualizador";

    // 1. PRIMERO BUSCAMOS EN SUPABASE
    const { data: userData } = await supabaseAdmin
      .from("usuarios")
      .select("usuario, password, rol")
      .eq("usuario", usuario)
      .maybeSingle();

    if (userData) {
      const match = await bcrypt.compare(password, userData.password);

      if (match) {
        usuarioValido = true;
        rol = userData.rol;
      }
    }

    // 2. SI LA CREDENCIAL ERA CORRECTA (ya no hay cuenta maestra quemada:
    //    todo acceso se valida contra la tabla `usuarios`).
    if (usuarioValido) {
      if (intentoRow) {
        await supabaseAdmin.from("intentos_login").delete().eq("id", huellaDigital);
      }

      const secretString = process.env.JWT_SECRET || process.env.CRM_PASSWORD || "tu_secreto_seguro";
      const secret = new TextEncoder().encode(secretString);

      const token = await new SignJWT({ usuario, rol })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('12h')
        .sign(secret);

      const cookieStore = await cookies();
      cookieStore.set("crm_auth", token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
      });

      await supabaseAdmin.from("logs_auditoria").insert({
        evento: "LOGIN_EXITOSO",
        fecha: new Date().toISOString(),
        ip: ip,
        dispositivo: dispositivo,
        usuario_ingresado: usuario,
        rol: rol
      });

      return NextResponse.json({ success: true, rol }, { status: 200 });
    }

    intentos += 1;
    const nuevoBloqueo = intentos >= 5 ? Date.now() + 900000 : 0;
    await supabaseAdmin
      .from("intentos_login")
      .upsert({ id: huellaDigital, intentos, bloqueado_hasta: nuevoBloqueo });

    await supabaseAdmin.from("logs_auditoria").insert({
      evento: "INTENTO_FALLIDO",
      fecha: new Date().toISOString(),
      ip: ip,
      usuario_ingresado: usuario,
      intento_numero: intentos
    });

    return NextResponse.json(
      { error: intentos >= 5 ? "Bloqueado por 15 min." : `Credenciales incorrectas. Intento ${intentos} de 5.` },
      { status: intentos >= 5 ? 429 : 401 }
    );
  } catch (error) {
    console.error("Error POST /api/login:", error);
    return NextResponse.json({ error: "Error en el servidor" }, { status: 500 });
  }
}
