/* eslint-disable @typescript-eslint/no-explicit-any -- a ficha é jsonb livre */
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Hand, OctagonX, PauseCircle, ScanText, Clock } from "lucide-react";
import { fichaDaPessoa } from "@/lib/atendimentos/leituras.functions";
import {
  DESFECHO,
  ENGAJAMENTO,
  ESTAGIO,
  SILENCIO,
  rotulo,
} from "@/lib/atendimentos/rotulosDaLeitura";
import { cn } from "@/lib/utils";

/**
 * O que a Leitura da conversa entendeu desta pessoa, no painel do chat.
 *
 * Fechado, é um resumo de duas linhas e, quando existe, o aviso que muda o
 * que se escreve agora: pediu para parar, quer falar com alguém, está
 * esperando a clínica, pediu um tempo. Aberto, mostra cada coisa com o trecho
 * exato da conversa que a sustenta, para ninguém ter de confiar na IA às cegas.
 */
export function CardDaLeitura({ telefone }: { telefone: string | null }) {
  const buscar = useServerFn(fichaDaPessoa);
  const [aberto, setAberto] = useState(false);
  const q = useQuery({
    queryKey: ["ficha-da-pessoa", telefone],
    queryFn: () => buscar({ data: { telefone } }),
    enabled: Boolean(telefone),
    staleTime: 5 * 60_000,
  });
  const f = q.data?.ficha as any;
  if (!f) return null;

  const parar = f.pediu_para_parar?.valor === "sim";
  const humano = f.pediu_humano?.valor === "sim";
  const daClinica = f.pendencia_aberta?.de_quem === "da_empresa";

  const etiquetas = [
    rotulo(ESTAGIO, f.estagio),
    f.produto_de_interesse,
    f.desfecho?.valor && f.desfecho.valor !== "em_aberto"
      ? rotulo(DESFECHO, f.desfecho.valor)
      : null,
    f.engajamento && !["pausado", "parar"].includes(f.engajamento)
      ? rotulo(ENGAJAMENTO, f.engajamento)
      : null,
  ].filter(Boolean) as string[];

  return (
    <section className="surface-card overflow-hidden">
      {parar && (
        <Aviso
          icone={OctagonX}
          tom="perigo"
          titulo="Pediu para não receber mais mensagens"
          prova={f.pediu_para_parar?.evidencia}
        />
      )}
      {!parar && humano && (
        <Aviso
          icone={Hand}
          tom="atencao"
          titulo="Quer falar com uma pessoa"
          prova={f.pediu_humano?.evidencia}
        />
      )}
      {!parar && f.pediu_pausa && (
        <Aviso
          icone={PauseCircle}
          tom="calmo"
          titulo={`Pediu um tempo${f.pediu_pausa.prazo ? ` · ${f.pediu_pausa.prazo}` : ""}${
            f.pediu_pausa.retorno_em && /^\d{4}-\d{2}-\d{2}$/.test(f.pediu_pausa.retorno_em)
              ? ` · volta ${f.pediu_pausa.retorno_em.slice(8, 10)}/${f.pediu_pausa.retorno_em.slice(5, 7)}`
              : ""
          }`}
          prova={f.pediu_pausa.evidencia}
        />
      )}

      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className="block w-full px-5 pb-4 pt-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className="flex items-center gap-2">
          <ScanText className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <span className="text-sm font-semibold">Leitura</span>
          <span className="ml-auto text-2xs text-muted-foreground">
            {q.data?.lidaAte ? `até ${horaCurta(q.data.lidaAte)}` : ""}
          </span>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
              aberto && "rotate-180",
            )}
          />
        </span>
        {f.resumo && (
          <span
            className={cn(
              "mt-2.5 block text-sm leading-relaxed text-foreground/90",
              !aberto && "line-clamp-3",
            )}
          >
            {f.resumo}
          </span>
        )}
        {etiquetas.length > 0 && (
          <span className="mt-3 flex flex-wrap gap-1.5">
            {etiquetas.map((e) => (
              <span
                key={e}
                className="rounded-full bg-muted px-2.5 py-0.5 text-2xs font-medium text-muted-foreground"
              >
                {e}
              </span>
            ))}
          </span>
        )}
        {daClinica && (
          <span className="mt-3 flex items-start gap-2 rounded-xl bg-coral-soft px-3 py-2 text-xs text-coral">
            <Clock className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>
              <strong className="font-semibold">Esperando a clínica:</strong>{" "}
              {f.pendencia_aberta.texto}
            </span>
          </span>
        )}
      </button>

      {aberto && (
        <div className="space-y-3 border-t border-border/70 px-5 py-4">
          <Fato rotulo="Quer" valor={f.intencao?.texto} prova={f.intencao?.evidencia} />
          <Fato
            rotulo="Objeção"
            valor={f.objecao_declarada?.texto}
            prova={f.objecao_declarada?.evidencia}
          />
          {!daClinica && (
            <Fato
              rotulo="Ficou com ele"
              valor={f.pendencia_aberta?.texto}
              prova={f.pendencia_aberta?.evidencia}
            />
          )}
          <Fato
            rotulo="Pediu e não temos"
            valor={f.pediu_algo_que_nao_temos?.texto}
            prova={f.pediu_algo_que_nao_temos?.evidencia}
          />
          <Fato rotulo="Silêncio" valor={rotulo(SILENCIO, f.tipo_de_silencio)} />
          {(f.fatos_novos ?? [])
            .filter((x: any) => !x?.sensivel)
            .map((x: any, i: number) => (
              <Fato key={i} rotulo="Contou" valor={x.texto} prova={x.evidencia} />
            ))}
          <Compromisso nivel={Number(f.nivel_de_compromisso) || 0} />
        </div>
      )}
    </section>
  );
}

function horaCurta(iso: string) {
  const d = new Date(iso);
  const hoje = new Date().toDateString() === d.toDateString();
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    ...(hoje ? {} : { day: "2-digit", month: "2-digit" }),
    hour: "2-digit",
    minute: "2-digit",
  });
}

const TONS = {
  perigo: "bg-danger-soft text-danger",
  atencao: "bg-warning-soft text-warning",
  calmo: "bg-muted text-foreground/80",
} as const;

function Aviso({
  icone: Icone,
  tom,
  titulo,
  prova,
}: {
  icone: typeof Hand;
  tom: keyof typeof TONS;
  titulo: string;
  prova?: string | null;
}) {
  return (
    <div className={cn("flex items-start gap-2.5 px-5 py-3 text-sm", TONS[tom])}>
      <Icone className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
      <div className="min-w-0">
        <p className="font-semibold leading-snug">{titulo}</p>
        {prova && <p className="mt-0.5 text-xs italic opacity-80">“{prova}”</p>}
      </div>
    </div>
  );
}

function Fato({
  rotulo: r,
  valor,
  prova,
}: {
  rotulo: string;
  valor?: string | null;
  prova?: string | null;
}) {
  if (!valor) return null;
  return (
    <div>
      <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">{r}</p>
      <p className="mt-0.5 text-sm leading-snug">{valor}</p>
      {prova && (
        <p className="mt-1 border-l-2 border-border pl-2 text-xs italic text-muted-foreground">
          “{prova}”
        </p>
      )}
    </div>
  );
}

function Compromisso({ nivel }: { nivel: number }) {
  return (
    <div>
      <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
        Compromisso
      </p>
      <div className="mt-1.5 flex items-center gap-1" aria-label={`${nivel} de 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              i <= nivel ? "bg-gradient-primary" : "bg-muted",
            )}
          />
        ))}
      </div>
    </div>
  );
}
