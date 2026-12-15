import type { ReactNode } from "react";

/**
 * BORRADOR de textos legales, pendiente de revisión profesional antes de abrir
 * al público. Los datos del titular entre corchetes deben completarse.
 */

type LegalDoc = { title: string; updated: string; sections: { heading: string; body: ReactNode }[] };

const OWNER = "[NOMBRE DEL TITULAR O SOCIEDAD] · [NIF] · [DOMICILIO] · [EMAIL DE CONTACTO]";

export const privacy: Record<"es" | "en", LegalDoc> = {
  es: {
    title: "Política de privacidad",
    updated: "Borrador · 15/12/2026",
    sections: [
      { heading: "Responsable", body: <>Responsable del tratamiento: {OWNER}.</> },
      {
        heading: "Qué datos tratamos",
        body: "Datos de cuenta (nombre, email, fecha de nacimiento), datos de perfil deportivo (nivel, mano, posición), datos de uso de la plataforma (reservas, partidos, competiciones), los vídeos y análisis que subes a Vision, tus conversaciones con el asistente de inteligencia artificial y, si eres responsable de un club, los datos de tu club.",
      },
      {
        heading: "Para qué",
        body: "Para prestarte el servicio (cuenta, reservas, partidos y competiciones), cumplir obligaciones legales y, solo si lo aceptas, enviarte novedades. La base legal es el contrato que aceptas al registrarte, el cumplimiento de obligaciones legales y tu consentimiento para las comunicaciones comerciales.",
      },
      {
        heading: "Clubes",
        body: "Cuando reservas en un club, ese club accede a los datos necesarios para gestionar tu reserva. Para los datos que cada club gestiona sobre sus clientes, el club es el responsable y PuntoLab actúa como encargado del tratamiento.",
      },
      {
        heading: "Inteligencia artificial (Anthropic)",
        body: (
          <>
            El asistente «¿Qué quieres aprender hoy?» y el análisis con IA de Vision usan Claude, un modelo de Anthropic PBC (Estados Unidos), que actúa como encargado del
            tratamiento. Solo cuando usas estas funciones se le envía lo necesario para responder: tu pregunta y la conversación, tu nivel y mano dominante, los datos
            medidos de tus análisis y, en el análisis de golpes, la foto del momento del impacto. Según sus condiciones comerciales, Anthropic no usa estos datos para
            entrenar sus modelos y los borra en un máximo de 30 días, salvo que deba conservarlos más tiempo por ley o para hacer cumplir su política de uso. La
            transferencia a Estados Unidos se ampara en las garantías del RGPD recogidas en el acuerdo de tratamiento de datos de Anthropic. Las conversaciones y los
            comentarios de la IA se guardan en tu cuenta de PuntoLab y solo los ves tú (y tu entrenador, en el caso de tus análisis). Las respuestas de la IA pueden
            contener errores: no sustituyen a un entrenador ni a un profesional sanitario. No incluyas en tus preguntas datos de salud ni de terceros. Más información
            en{" "}
            <a href="https://privacy.claude.com" target="_blank" rel="noopener noreferrer" className="underline">
              privacy.claude.com
            </a>
            .
          </>
        ),
      },
      {
        heading: "Dónde se guardan",
        body: "En servidores de proveedores ubicados en la Unión Europea, con los que existen contratos de encargo de tratamiento, salvo lo indicado sobre la inteligencia artificial.",
      },
      {
        heading: "Menores",
        body: "Los menores de 14 años solo pueden registrarse con el consentimiento de su madre, padre o tutor legal.",
      },
      {
        heading: "Tus derechos",
        body: "Puedes acceder, rectificar, suprimir, oponerte, limitar el tratamiento y portar tus datos escribiendo al email de contacto. También puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).",
      },
      { heading: "Conservación", body: "Mientras tengas cuenta y, después, el tiempo exigido por la ley." },
    ],
  },
  en: {
    title: "Privacy policy",
    updated: "Draft · 15/12/2026",
    sections: [
      { heading: "Controller", body: <>Data controller: {OWNER}.</> },
      {
        heading: "Data we process",
        body: "Account data (name, email, date of birth), sports profile (level, hand, side), platform usage (bookings, matches, competitions), the videos and analyses you upload to Vision, your conversations with the AI assistant and, if you manage a club, your club's data.",
      },
      {
        heading: "Purposes",
        body: "To provide the service, comply with legal obligations and, only if you agree, send you news. Legal bases: the contract you accept when signing up, legal obligations and your consent for marketing.",
      },
      {
        heading: "Clubs",
        body: "When you book at a club, that club accesses the data needed to manage your booking. For customer data each club manages, the club is the controller and PuntoLab acts as processor.",
      },
      {
        heading: "Artificial intelligence (Anthropic)",
        body: (
          <>
            The «What do you want to learn today?» assistant and Vision's AI analysis use Claude, a model by Anthropic PBC (United States), acting as data processor.
            Only when you use these features is it sent what it needs to answer: your question and the conversation, your level and dominant hand, the measured data of
            your analyses and, for stroke analysis, the photo of the moment of impact. Under its commercial terms, Anthropic does not use this data to train its models
            and deletes it within 30 days, unless it must keep it longer by law or to enforce its usage policy. The transfer to the United States relies on the GDPR
            safeguards in Anthropic&apos;s data processing agreement. Conversations and AI comments are stored in your PuntoLab account and only you can see them (and your
            coach, for your analyses). AI answers may contain mistakes: they do not replace a coach or a healthcare professional. Do not include health data or other
            people&apos;s data in your questions. More information at{" "}
            <a href="https://privacy.claude.com" target="_blank" rel="noopener noreferrer" className="underline">
              privacy.claude.com
            </a>
            .
          </>
        ),
      },
      { heading: "Storage", body: "On servers of providers located in the European Union, under data processing agreements, except as stated about artificial intelligence." },
      { heading: "Minors", body: "Children under 14 may only sign up with the consent of a parent or legal guardian." },
      {
        heading: "Your rights",
        body: "You can access, rectify, erase, object, restrict and port your data by writing to the contact email. You may also complain to the Spanish Data Protection Agency (aepd.es).",
      },
      { heading: "Retention", body: "While your account exists and afterwards for the period required by law." },
    ],
  },
};

export const terms: Record<"es" | "en", LegalDoc> = {
  es: {
    title: "Condiciones de uso",
    updated: "Borrador · 30/11/2026",
    sections: [
      { heading: "Titular", body: <>PuntoLab es un servicio de {OWNER}.</> },
      {
        heading: "El servicio",
        body: "PuntoLab conecta a jugadores, clubes y organizadores para reservar pistas, organizar partidos y gestionar competiciones. Las pistas y servicios deportivos los presta cada club, que es responsable de ellos.",
      },
      {
        heading: "Tu cuenta",
        body: "Debes dar datos reales, mantener tu contraseña en secreto y no crear cuentas para otras personas sin su permiso. Podemos suspender cuentas que incumplan estas condiciones.",
      },
      {
        heading: "Clubes y organizadores",
        body: "Los clubes y organizadores se verifican antes de aparecer públicamente. Son responsables de la información, precios y condiciones que publican.",
      },
      {
        heading: "Conducta",
        body: "No está permitido suplantar a otras personas, publicar contenido ofensivo, manipular resultados o niveles, ni usar la plataforma de forma fraudulenta.",
      },
      {
        heading: "Cambios",
        body: "Podemos actualizar estas condiciones; te avisaremos de los cambios importantes.",
      },
    ],
  },
  en: {
    title: "Terms of use",
    updated: "Draft · 30/11/2026",
    sections: [
      { heading: "Provider", body: <>PuntoLab is a service of {OWNER}.</> },
      {
        heading: "The service",
        body: "PuntoLab connects players, clubs and organizers to book courts, organize matches and run competitions. Courts and sports services are provided by each club, which is responsible for them.",
      },
      {
        heading: "Your account",
        body: "Provide accurate data, keep your password secret and do not create accounts for others without permission. We may suspend accounts that breach these terms.",
      },
      {
        heading: "Clubs and organizers",
        body: "Clubs and organizers are verified before appearing publicly and are responsible for the information, prices and conditions they publish.",
      },
      {
        heading: "Conduct",
        body: "Impersonation, offensive content, manipulating results or levels and fraudulent use are not allowed.",
      },
      { heading: "Changes", body: "We may update these terms and will notify you of important changes." },
    ],
  },
};

export function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <h1 className="text-3xl font-black tracking-tight">{doc.title}</h1>
      <p className="mt-2 text-sm text-muted">{doc.updated}</p>
      <div className="mt-8 space-y-6">
        {doc.sections.map((s) => (
          <section key={s.heading}>
            <h2 className="font-bold">{s.heading}</h2>
            <p className="mt-1 text-muted">{s.body}</p>
          </section>
        ))}
      </div>
    </main>
  );
}
