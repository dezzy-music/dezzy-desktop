import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type RefObject } from "react";
import { BANNER_PRESETS, type BannerPreset } from "@shared/sections";
import { Icon } from "./Icon";

/** Duración máxima del video de portada (s) y lado corto del 720p. */
const LOOP_SECONDS = 15;
const SHORT_SIDE = 720;
const LONG_SIDE = 1280;

const PRESET_LABEL: Record<BannerPreset, string> = {
  tiktok: "Cian y rosa sobre negro",
  electric: "Cian, violeta y rosa",
  dusk: "Rosa, vino y cian",
  wine: "Vino y dorado",
};

export function presetOf(banner: string | null): BannerPreset {
  const id = banner?.startsWith("preset:") ? banner.slice(7) : "";
  return (BANNER_PRESETS as readonly string[]).includes(id)
    ? (id as BannerPreset)
    : "tiktok";
}

/**
 * Si el video de portada puede moverse: se pausa fuera de vista, con la ventana oculta,
 * con «reducir movimiento» del sistema o con ahorro de batería (sin cargar y ≤ 20 %).
 */
export function useCoverMotion(ref: RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(true);
  const [shown, setShown] = useState(() => !document.hidden);
  const [reduced, setReduced] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [saver, setSaver] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      threshold: 0.2,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const onMq = () => setReduced(mq.matches);
    const onVis = () => setShown(!document.hidden);
    mq.addEventListener("change", onMq);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      mq.removeEventListener("change", onMq);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    type Battery = EventTarget & { charging: boolean; level: number };
    const getBattery = (
      navigator as Navigator & { getBattery?: () => Promise<Battery> }
    ).getBattery;
    if (!getBattery) return;
    let battery: Battery | null = null;
    const update = () =>
      battery && setSaver(!battery.charging && battery.level <= 0.2);
    void getBattery.call(navigator).then((b) => {
      battery = b;
      update();
      b.addEventListener("chargingchange", update);
      b.addEventListener("levelchange", update);
    });
    return () => {
      battery?.removeEventListener("chargingchange", update);
      battery?.removeEventListener("levelchange", update);
    };
  }, []);

  return visible && shown && !reduced && !saver;
}

/** La portada: degradado de Dezzy, foto o video en bucle (con su fotograma como póster). */
export function BannerArt({
  banner,
  video,
}: {
  banner: string | null;
  video: string | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const move = useCoverMotion(box);
  const photo = banner?.startsWith("https://") ? banner : null;
  const [videoFailed, setVideoFailed] = useState<string | null>(null);
  const loop = video && videoFailed !== video ? video : null;

  useEffect(() => {
    const v = player.current;
    if (!v) return;
    if (move) void v.play().catch(() => undefined);
    else v.pause();
  }, [move, loop]);

  return (
    <div
      ref={box}
      className={`pban preset-${presetOf(banner)}`}
      aria-hidden="true"
    >
      {photo && <img src={photo} alt="" referrerPolicy="no-referrer" />}
      {loop && (
        <video
          ref={player}
          src={loop}
          poster={photo ?? undefined}
          muted
          loop
          playsInline
          preload="metadata"
          disablePictureInPicture
          onError={() => setVideoFailed(loop)}
        />
      )}
    </div>
  );
}

// ── Preparar lo que se sube ─────────────────────────────────────────────────────

const toBytes = async (blob: Blob): Promise<Uint8Array> =>
  new Uint8Array(await blob.arrayBuffer());

function canvasBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(new Error("No se pudo preparar la imagen")),
      type,
      quality,
    ),
  );
}

/** Foto: como mucho 1920 px de lado largo, en JPEG. */
async function preparePhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Esa imagen no se puede abrir");
  });
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvasBlob(canvas, "image/jpeg", 0.86);
}

/**
 * Video: los primeros 15 s, a 720p como mucho y sin sonido (se regraba desde un canvas,
 * así que la pista de audio no llega). Devuelve el bucle en WebM y su primer fotograma.
 */
async function prepareVideo(
  file: File,
  onProgress: (p: number) => void,
): Promise<{ video: Blob; poster: Blob }> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error("Ese video no se puede abrir"));
    });
    const w0 = v.videoWidth;
    const h0 = v.videoHeight;
    if (!w0 || !h0) throw new Error("Ese video no tiene imagen");
    const scale = Math.min(
      1,
      SHORT_SIDE / Math.min(w0, h0),
      LONG_SIDE / Math.max(w0, h0),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.round((w0 * scale) / 2) * 2;
    canvas.height = Math.round((h0 * scale) / 2) * 2;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No se pudo preparar el video");
    const length = Math.min(
      LOOP_SECONDS,
      Number.isFinite(v.duration) && v.duration > 0 ? v.duration : LOOP_SECONDS,
    );

    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const poster = await canvasBlob(canvas, "image/jpeg", 0.86);

    const mime = [
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
    ].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) throw new Error("Este equipo no puede grabar el video");
    const recorder = new MediaRecorder(canvas.captureStream(30), {
      mimeType: mime,
      videoBitsPerSecond: 2_500_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const stopped = new Promise<void>(
      (resolve) => (recorder.onstop = () => resolve()),
    );

    v.currentTime = 0;
    recorder.start(500);
    await v.play();
    await new Promise<void>((resolve) => {
      const step = () => {
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        onProgress(Math.min(1, v.currentTime / length));
        if (v.ended || v.currentTime >= length) return resolve();
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    v.pause();
    recorder.stop();
    await stopped;
    return { video: new Blob(chunks, { type: "video/webm" }), poster };
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}

// ── Hoja «Portada» ──────────────────────────────────────────────────────────────

type Kind = "photo" | "video" | "gradient";

export function CoverSheet({
  banner,
  video,
  onClose,
}: {
  banner: string | null;
  video: string | null;
  onClose(): void;
}) {
  const [kind, setKind] = useState<Kind>(
    video ? "video" : banner?.startsWith("https://") ? "photo" : "gradient",
  );
  const [preview, setPreview] = useState<{
    banner: string | null;
    video: string | null;
  }>({ banner, video });
  const [pending, setPending] = useState<{
    photo?: Blob;
    video?: Blob;
    poster?: Blob;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);

  useEffect(
    () => () => urls.current.forEach((u) => URL.revokeObjectURL(u)),
    [],
  );
  const local = (blob: Blob): string => {
    const u = URL.createObjectURL(blob);
    urls.current.push(u);
    return u;
  };

  // Los `blob:` sólo valen para la vista previa; BannerArt pide https para la foto.
  const shown = {
    banner: pending?.photo || pending?.poster ? null : preview.banner,
    video: preview.video,
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      if (kind === "photo") {
        setBusy("Preparando la foto…");
        const photo = await preparePhoto(f);
        setPending({ photo });
        setPreview({ banner: local(photo), video: null });
      } else {
        setBusy("Preparando el video… 0 %");
        const out = await prepareVideo(f, (p) =>
          setBusy(`Preparando el video… ${Math.round(p * 100)} %`),
        );
        setPending({ video: out.video, poster: out.poster });
        setPreview({ banner: local(out.poster), video: local(out.video) });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setError(null);
    try {
      let nextBanner = preview.banner;
      let nextVideo = preview.video;
      if (pending?.photo) {
        setBusy("Subiendo la foto…");
        nextBanner = await window.dezzy.social.upload(
          await toBytes(pending.photo),
          "image/jpeg",
        );
        if (!nextBanner)
          throw new Error(
            "No se pudo subir la foto. Revisa la conexión e inténtalo otra vez.",
          );
        nextVideo = null;
      } else if (pending?.video && pending.poster) {
        setBusy("Subiendo el video…");
        const [v, p] = await Promise.all([
          window.dezzy.social.upload(
            await toBytes(pending.video),
            "video/webm",
          ),
          window.dezzy.social.upload(
            await toBytes(pending.poster),
            "image/jpeg",
          ),
        ]);
        if (!v || !p)
          throw new Error(
            "No se pudo subir el video. Revisa la conexión e inténtalo otra vez.",
          );
        nextBanner = p;
        nextVideo = v;
      }
      setBusy("Guardando…");
      const r = await window.dezzy.social.setBanner(nextBanner, nextVideo);
      if (!r.ok) throw new Error(r.message);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const changed =
    pending !== null || preview.banner !== banner || preview.video !== video;
  const accept =
    kind === "photo"
      ? "image/jpeg,image/png,image/webp"
      : "video/mp4,video/webm,video/quicktime";

  return createPortal(
    <div
      className="dialog-scrim"
      role="presentation"
      onMouseDown={(e) => !busy && e.target === e.currentTarget && onClose()}
    >
      <div
        className="dialog cover-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cover-title"
      >
        <h2 id="cover-title">Portada</h2>
        <div className="cover-preview">
          {pending?.photo || pending?.poster ? (
            <div className={`pban preset-${presetOf(null)}`} aria-hidden="true">
              {pending.video && preview.video ? (
                <video
                  src={preview.video}
                  poster={preview.banner ?? undefined}
                  muted
                  loop
                  autoPlay
                  playsInline
                />
              ) : (
                preview.banner && <img src={preview.banner} alt="" />
              )}
            </div>
          ) : (
            <BannerArt banner={shown.banner} video={shown.video} />
          )}
          {busy && (
            <div className="cover-busy" role="status">
              <span className="spinner" /> {busy}
            </div>
          )}
        </div>

        <div
          className="segmented"
          role="radiogroup"
          aria-label="Tipo de portada"
        >
          {(
            [
              ["photo", "image", "Foto"],
              ["video", "movie", "Video"],
              ["gradient", "gradient", "Degradado"],
            ] as const
          ).map(([k, icon, label]) => (
            <button
              key={k}
              role="radio"
              aria-checked={kind === k}
              className={kind === k ? "on" : undefined}
              disabled={!!busy}
              onClick={() => setKind(k)}
            >
              <Icon name={icon} size={18} /> {label}
            </button>
          ))}
        </div>

        {kind === "gradient" ? (
          <div
            className="cover-presets"
            role="radiogroup"
            aria-label="Degradado"
          >
            {BANNER_PRESETS.map((id) => {
              const value = `preset:${id}`;
              const on = !pending && preview.banner === value;
              return (
                <button
                  key={id}
                  role="radio"
                  aria-checked={on}
                  aria-label={PRESET_LABEL[id]}
                  title={PRESET_LABEL[id]}
                  className={`pban preset-${id}${on ? " on" : ""}`}
                  disabled={!!busy}
                  onClick={() => {
                    setPending(null);
                    setPreview({ banner: value, video: null });
                  }}
                />
              );
            })}
          </div>
        ) : (
          <>
            <button
              className="btn tonal"
              disabled={!!busy}
              onClick={() => file.current?.click()}
            >
              <Icon
                name={
                  kind === "photo" ? "add_photo_alternate" : "video_library"
                }
              />{" "}
              {kind === "photo" ? "Elegir foto" : "Elegir video"}
            </button>
            <p className="muted cover-hint">
              {kind === "photo"
                ? "Se sube al almacén de fotos de la red social. Todo el mundo la ve."
                : "Se usan los primeros 15 segundos, a 720p y sin sonido. Las otras apps de la red ven su primer fotograma."}
            </p>
            <input
              ref={file}
              type="file"
              accept={accept}
              hidden
              onChange={(e) => {
                void pick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </>
        )}

        {error && (
          <p className="cover-error" role="alert">
            <Icon name="error" size={18} /> {error}
          </p>
        )}

        <div className="cover-acts">
          <button className="btn text" onClick={onClose} disabled={!!busy}>
            Cancelar
          </button>
          <button
            className="btn filled"
            onClick={() => void save()}
            disabled={!!busy || !changed}
          >
            Guardar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
