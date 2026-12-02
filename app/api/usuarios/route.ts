import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { jwtVerify } from "jose";
import { cookies } from "next/headers";
import bcrypt from "bcryptjs";

async function getSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get("crm_auth")?.value;
  if (!token) return null;

  try {
    const secretString = process.env.JWT_SECRET || process.env.CRM_PASSWORD || "tu_secreto_seguro";
    const secret = new TextEncoder().encode(secretString);
    const { payload } = await jwtVerify(token, secret);
    return payload;
  } catch {
    return null;
  }
}

// 🔥 Solo el "administrador" puede gestionar la base de usuarios
const puedeAdministrar = (rol: string) => rol === "administrador";

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session || !puedeAdministrar(session.rol as string)) {
      return NextResponse.json({ error: "Permisos insuficientes" }, { status: 403 });
    }

    const { nuevoUsuario, password, rol } = await req.json();

    const { data: existe } = await supabaseAdmin
      .from("usuarios")
      .select("id")
      .eq("usuario", nuevoUsuario)
      .maybeSingle();
    if (existe) return NextResponse.json({ error: "El usuario ya existe" }, { status: 400 });

    const hashedPassword = await bcrypt.hash(password, 10);

    const { error } = await supabaseAdmin.from("usuarios").insert({
      usuario: nuevoUsuario,
      password: hashedPassword,
      rol: rol,
      creado_por: session.usuario,
      fecha_creacion: new Date().toISOString(),
    });
    if (error) {
      // Violación de unicidad por carrera entre la comprobación y el insert.
      if (error.code === "23505") {
        return NextResponse.json({ error: "El usuario ya existe" }, { status: 400 });
      }
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error POST /api/usuarios:", error);
    return NextResponse.json({ error: "Error en el servidor" }, { status: 500 });
  }
}

export async function GET() {
  try {
    const session = await getSession();
    if (!session || !puedeAdministrar(session.rol as string)) {
      return NextResponse.json({ error: "No autorizado" }, { status: 403 });
    }

    // No se devuelve el hash de contraseña al cliente.
    const { data, error } = await supabaseAdmin
      .from("usuarios")
      .select("id, usuario, rol, creado_por, fecha_creacion")
      .order("fecha_creacion", { ascending: false });
    if (error) throw error;

    const usuarios = (data ?? []).map((u) => ({
      id: u.id,
      usuario: u.usuario,
      rol: u.rol,
      creadoPor: u.creado_por,
      fechaCreacion: u.fecha_creacion,
    }));

    return NextResponse.json(usuarios);
  } catch (error) {
    console.error("Error GET /api/usuarios:", error);
    return NextResponse.json({ error: "Error al obtener usuarios" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const session = await getSession();
    if (!session || !puedeAdministrar(session.rol as string)) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

    const { id, usuario, password, rol } = await req.json();

    // El nombre no puede chocar con el de OTRO usuario (distinto id).
    const { data: conflict } = await supabaseAdmin
      .from("usuarios")
      .select("id")
      .eq("usuario", usuario)
      .neq("id", id)
      .maybeSingle();
    if (conflict) return NextResponse.json({ error: "El nombre de usuario ya está en uso" }, { status: 400 });

    const updates: Record<string, unknown> = { usuario, rol };
    if (password && password.trim() !== "") {
      updates.password = await bcrypt.hash(password, 10);
    }

    const { error } = await supabaseAdmin.from("usuarios").update(updates).eq("id", id);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error PUT /api/usuarios:", error);
    return NextResponse.json({ error: "Error al actualizar" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await getSession();
    if (!session || !puedeAdministrar(session.rol as string)) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

    const { id } = await req.json();
    const { error } = await supabaseAdmin.from("usuarios").delete().eq("id", id);
    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error DELETE /api/usuarios:", error);
    return NextResponse.json({ error: "Error al eliminar" }, { status: 500 });
  }
}
