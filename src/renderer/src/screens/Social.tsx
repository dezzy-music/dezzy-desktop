import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { nip19 } from "nostr-tools";
import type { Track } from "@shared/music";
import type {
  ChatMessage,
  Listening,
  ProfileStats,
  SocialComment,
  SocialPost,
  SocialState,
} from "@shared/sections";
import { Avatar } from "../components/Brand";
import { BannerArt, CoverSheet } from "../components/Cover";
import { Icon } from "../components/Icon";
import { TopBar } from "../components/Layout";
import { StateBox, Tabs, Thumb, timeAgo } from "../components/Section";
import { currentTrack, usePlayer } from "../store/player";
import { useUi } from "../store/ui";

type Tab = "community" | "following" | "discover" | "chats";

const TABS: { id: Tab; label: string }[] = [
  { id: "community", label: "Comunidad" },
  { id: "following", label: "Siguiendo" },
  { id: "discover", label: "Descubrir" },
  { id: "chats", label: "Chats" },
];

/** Abre el perfil de alguien desde cualquier publicación o lista. */
const OpenProfile = createContext<(pubkey: string) => void>(() => undefined);

const EMPTY: SocialState = {
  linked: false,
  me: null,
  following: [],
  profiles: {},
  conversations: [],
};

function shortKey(pubkey: string): string {
  try {
    const npub = nip19.npubEncode(pubkey);
    return `${npub.slice(0, 10)}…${npub.slice(-4)}`;
  } catch {
    return pubkey.slice(0, 8);
  }
}

/** npub, nprofile o clave en hexadecimal → clave pública hex; null si no vale. */
function parseKey(raw: string): string | null {
  const v = raw.trim().replace(/^nostr:/, "");
  if (/^[0-9a-f]{64}$/i.test(v)) return v.toLowerCase();
  try {
    const d = nip19.decode(v);
    if (d.type === "npub") return d.data;
    if (d.type === "nprofile") return d.data.pubkey;
  } catch {
    // No es un identificador válido.
  }
  return null;
}

function useSocial(): SocialState {
  const [state, setState] = useState<SocialState>(EMPTY);
  useEffect(() => {
    void window.dezzy.social.get().then(setState);
    return window.dezzy.social.onChange(setState);
  }, []);
  return state;
}

export function SocialScreen() {
  const social = useSocial();
  const navigate = useUi((s) => s.navigate);
  const [tab, setTab] = useState<Tab>("community");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [openChat, setOpenChat] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const name = useCallback(
    (pk: string) => social.profiles[pk]?.name || shortKey(pk),
    [social.profiles],
  );

  const startChat = (pk: string) => {
    setOpenChat(pk);
    setTab("chats");
  };

  return (
    <OpenProfile.Provider value={setProfile}>
      <TopBar />
      <div className="soc">
        <div className="feed">
          {profile ? (
            <ProfileView
              key={profile}
              pubkey={profile}
              social={social}
              name={name}
              onBack={() => setProfile(null)}
              onChat={(pk) => {
                setProfile(null);
                startChat(pk);
              }}
            />
          ) : (
            <>
              <div className="sec-head">
                <h1>Social</h1>
                {social.me && (
                  <button
                    className="btn text"
                    onClick={() => social.me && setProfile(social.me)}
                  >
                    <Avatar
                      src={social.profiles[social.me]?.picture ?? null}
                      name={social.profiles[social.me]?.name ?? null}
                      size={24}
                    />{" "}
                    Mi perfil
                  </button>
                )}
                <button
                  className="btn tonal"
                  onClick={() => setAdding(!adding)}
                  disabled={!social.linked}
                  title={
                    social.linked
                      ? undefined
                      : "Vincula tu red social desde el móvil"
                  }
                >
                  <Icon name="person_add" /> Añadir amigo
                </button>
                <label className="field" style={{ width: 240 }}>
                  <Icon name="search" size={20} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar"
                    aria-label="Buscar en Social"
                  />
                </label>
              </div>

              {!social.linked && (
                <div className="banner">
                  <Icon name="phonelink" />
                  <span>
                    Puedes leer la comunidad. Para publicar, seguir a gente y
                    chatear, vincula de nuevo desde el móvil: tu identidad de
                    Dezzy viaja cifrada, sin escribir tus 12 palabras.
                  </span>
                  <button
                    className="btn tonal"
                    onClick={() => navigate("settings")}
                  >
                    Vincular
                  </button>
                </div>
              )}

              {adding && social.linked && (
                <AddFriend
                  social={social}
                  onDone={() => setAdding(false)}
                  name={name}
                />
              )}

              <Tabs<Tab>
                tabs={TABS}
                value={tab}
                onChange={setTab}
                label="Social"
              />

              {tab === "chats" ? (
                <Chats
                  social={social}
                  name={name}
                  open={openChat}
                  onOpen={setOpenChat}
                />
              ) : tab === "discover" ? (
                <Discover
                  social={social}
                  name={name}
                  query={query}
                  onChat={startChat}
                />
              ) : (
                <Feed
                  key={tab}
                  social={social}
                  mode={tab === "following" ? "following" : "discover"}
                  name={name}
                  query={query}
                />
              )}
            </>
          )}
        </div>
        <Rail social={social} name={name} onChat={startChat} />
      </div>
    </OpenProfile.Provider>
  );
}

function AddFriend({
  social,
  onDone,
  name,
}: {
  social: SocialState;
  onDone(): void;
  name(pk: string): string;
}) {
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const key = parseKey(value);
  const follow = () => {
    if (!key) return;
    if (key === social.me) return setMsg("Esa es tu propia cuenta.");
    void window.dezzy.social.follow(key, true).then(() => {
      setMsg(`Ahora sigues a ${name(key)}`);
      setValue("");
      setTimeout(onDone, 1200);
    });
  };
  return (
    <div className="user-result">
      <Icon name="person_add" />
      <input
        className="grow"
        style={{
          background: "none",
          border: "none",
          outline: "none",
          color: "var(--on-surface)",
          font: "inherit",
        }}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setMsg(null);
        }}
        onKeyDown={(e) => e.key === "Enter" && follow()}
        placeholder="Pega su identificador de Dezzy (npub…)"
        aria-label="Identificador de tu amigo"
        autoFocus
      />
      {msg && <small className="muted">{msg}</small>}
      <button className="btn filled" disabled={!key} onClick={follow}>
        Seguir
      </button>
    </div>
  );
}

function Compose({ social }: { social: SocialState }) {
  const playing = usePlayer((s) => currentTrack(s));
  const [text, setText] = useState("");
  const [withSong, setWithSong] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const me = social.me ? social.profiles[social.me] : null;
  const track = withSong ? playing : null;
  const publish = () => {
    if (!text.trim() && !track) return;
    setBusy(true);
    setError(false);
    void window.dezzy.social.post(text.trim(), track).then((ok) => {
      setBusy(false);
      if (ok) setText("");
      else setError(true);
    });
  };
  return (
    <>
      <div className="compose">
        <Avatar src={me?.picture ?? null} name={me?.name ?? null} size={32} />
        <input
          value={text}
          maxLength={2000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && publish()}
          placeholder="¿Qué estás escuchando?"
          aria-label="Escribe una publicación"
        />
        <button
          className="btn filled"
          disabled={busy || (!text.trim() && !track)}
          onClick={publish}
        >
          {busy ? "Publicando…" : "Publicar"}
        </button>
      </div>
      {playing && (
        <label className="compose-track">
          <input
            type="checkbox"
            checked={withSong}
            onChange={(e) => setWithSong(e.target.checked)}
          />
          Adjuntar «{playing.title}» de {playing.artists}
        </label>
      )}
      {error && (
        <p className="error-text" role="alert">
          No se ha podido publicar. Prueba otra vez.
        </p>
      )}
    </>
  );
}

function Feed({
  social,
  mode,
  name,
  query,
}: {
  social: SocialState;
  mode: "discover" | "following";
  name(pk: string): string;
  query: string;
}) {
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const followingKey = social.following.join(",");

  const load = useCallback(() => {
    setPosts(null);
    setError(null);
    let cancelled = false;
    void window.dezzy.social.feed(mode).then((r) => {
      if (cancelled) return;
      if (r.ok) {
        setPosts(r.posts);
        setMore(r.posts.length > 0);
      } else setError(r.message);
    });
    return () => {
      cancelled = true;
    };
    // La lista de seguidos cambia el feed «Siguiendo».
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, mode === "following" ? followingKey : ""]);

  useEffect(load, [load]);

  const loadMore = () => {
    if (!posts?.length) return;
    setLoadingMore(true);
    void window.dezzy.social
      .feed(mode, posts[posts.length - 1].createdAt - 1)
      .then((r) => {
        setLoadingMore(false);
        if (r.ok) {
          const known = new Set(posts.map((p) => p.id));
          const fresh = r.posts.filter((p) => !known.has(p.id));
          setPosts([...posts, ...fresh]);
          setMore(fresh.length > 0);
        }
      });
  };

  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      q && posts
        ? posts.filter((p) =>
            `${p.text} ${name(p.author)} ${p.track?.title ?? ""} ${p.track?.artists ?? ""}`
              .toLowerCase()
              .includes(q),
          )
        : posts,
    [posts, q, name],
  );

  return (
    <>
      {social.linked && <Compose social={social} />}
      {mode === "following" &&
        social.linked &&
        social.following.length === 0 && (
          <StateBox icon="group" title="Aún no sigues a nadie">
            Busca gente en «Descubrir» o añade a un amigo con su identificador.
          </StateBox>
        )}
      {mode === "following" && !social.linked && (
        <StateBox
          icon="group"
          title="Vincula tu red social para ver a quién sigues"
        />
      )}
      {shown === null && !error && (
        <div className="loading-line" aria-label="Cargando" />
      )}
      {error && (
        <StateBox
          icon="cloud_off"
          title="No he podido cargar las publicaciones"
          action={
            <button className="btn tonal" onClick={load}>
              Reintentar
            </button>
          }
        >
          {error}
        </StateBox>
      )}
      {shown &&
        shown.length === 0 &&
        !(mode === "following" && social.following.length === 0) && (
          <StateBox
            icon="forum"
            title={q ? "Nada coincide" : "Todavía no hay publicaciones"}
          />
        )}
      {shown?.map((p) => (
        <Post key={p.id} post={p} social={social} name={name} />
      ))}
      {posts && posts.length > 0 && more && !q && (
        <button
          className="btn text"
          onClick={loadMore}
          disabled={loadingMore}
          style={{ margin: "0 auto", display: "flex" }}
        >
          {loadingMore ? "Cargando…" : "Ver más"}
        </button>
      )}
    </>
  );
}

function SongCard({ track }: { track: Track }) {
  const playRadio = usePlayer((s) => s.playRadio);
  return (
    <div className="song">
      <Thumb src={track.thumbnail} />
      <span className="grow">
        <b>{track.title}</b>
        <small>{track.artists}</small>
      </span>
      <button className="btn tonal" onClick={() => playRadio(track)}>
        <Icon name="play_arrow" filled /> Escuchar
      </button>
    </div>
  );
}

function Post({
  post,
  social,
  name,
}: {
  post: SocialPost;
  social: SocialState;
  name(pk: string): string;
}) {
  const author = social.profiles[post.author];
  const openProfile = useContext(OpenProfile);
  const [liked, setLiked] = useState(post.likedByMe);
  const [likes, setLikes] = useState(post.likes);
  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState<SocialComment[] | null>(null);
  const [count, setCount] = useState(post.comments);
  const [reply, setReply] = useState("");
  const [copied, setCopied] = useState(false);

  const like = () => {
    if (!social.linked) return;
    const next = !liked;
    setLiked(next);
    setLikes((n) => n + (next ? 1 : -1));
    void window.dezzy.social.like(post.id, post.author, liked).then((ok) => {
      if (!ok) {
        setLiked(!next);
        setLikes((n) => n + (next ? -1 : 1));
      }
    });
  };

  const toggleComments = () => {
    setOpen(!open);
    if (!open && comments === null)
      void window.dezzy.social.comments(post.id).then(setComments);
  };

  const sendReply = () => {
    const t = reply.trim();
    if (!t) return;
    setReply("");
    void window.dezzy.social.comment(post.id, post.author, t).then((c) => {
      if (c) {
        setComments((list) => [...(list ?? []), c]);
        setCount((n) => n + 1);
      }
    });
  };

  const share = () => {
    const text = post.track
      ? `${post.track.title} — ${post.track.artists}${post.text ? `\n${post.text}` : ""}`
      : post.text;
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <article className="post">
      <div className="who2">
        <button
          className="who-btn grow"
          onClick={() => openProfile(post.author)}
          aria-label={`Ver el perfil de ${name(post.author)}`}
        >
          <Avatar
            src={author?.picture ?? null}
            name={author?.name ?? null}
            size={36}
          />
          <span style={{ minWidth: 0 }}>
            <b>{name(post.author)}</b>
            <small style={{ display: "block" }}>
              {timeAgo(post.createdAt * 1000)}
            </small>
          </span>
        </button>
        {social.linked &&
          post.author !== social.me &&
          !social.following.includes(post.author) && (
            <button
              className="btn text"
              onClick={() => void window.dezzy.social.follow(post.author, true)}
            >
              Seguir
            </button>
          )}
      </div>
      {post.text && <p>{post.text}</p>}
      {post.image && (
        <img
          className="post-img"
          src={post.image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      )}
      {post.track && <SongCard track={post.track} />}
      <div className="acts2">
        <button
          className={liked ? "on" : undefined}
          onClick={like}
          disabled={!social.linked}
          aria-pressed={liked}
          aria-label={liked ? "Quitar me gusta" : "Me gusta"}
        >
          <Icon name="favorite" filled={liked} size={18} /> {likes}
        </button>
        <button
          onClick={toggleComments}
          aria-expanded={open}
          aria-label="Comentarios"
        >
          <Icon name="chat_bubble" size={18} /> {count}
        </button>
        <button onClick={share} aria-label="Compartir">
          <Icon name={copied ? "check" : "share"} size={18} />{" "}
          {copied ? "Copiado" : "Compartir"}
        </button>
      </div>
      {open && (
        <div className="comments">
          {comments === null && (
            <div className="loading-line" aria-label="Cargando comentarios" />
          )}
          {comments?.length === 0 && (
            <span className="muted" style={{ fontSize: 13 }}>
              Sin comentarios todavía.
            </span>
          )}
          {comments?.map((c) => (
            <div className="comment" key={c.id}>
              <Avatar
                src={social.profiles[c.author]?.picture ?? null}
                name={social.profiles[c.author]?.name ?? null}
                size={24}
              />
              <span>
                <b>{name(c.author)}</b>
                {c.text}
              </span>
            </div>
          ))}
          {social.linked && (
            <div className="chatin">
              <input
                value={reply}
                maxLength={2000}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendReply()}
                placeholder="Escribe un comentario…"
                aria-label="Escribe un comentario"
              />
              <button
                className="iconbtn"
                onClick={sendReply}
                disabled={!reply.trim()}
                aria-label="Enviar comentario"
              >
                <Icon name="send" />
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

/** Gente que publica en la comunidad y que todavía no sigues. */
function Discover({
  social,
  name,
  query,
  onChat,
}: {
  social: SocialState;
  name(pk: string): string;
  query: string;
  onChat(pk: string): void;
}) {
  const [authors, setAuthors] = useState<
    { pubkey: string; posts: number; last: SocialPost }[] | null
  >(null);
  useEffect(() => {
    void window.dezzy.social.feed("discover").then((r) => {
      if (!r.ok) return setAuthors([]);
      const map = new Map<
        string,
        { pubkey: string; posts: number; last: SocialPost }
      >();
      for (const p of r.posts) {
        const a = map.get(p.author);
        if (a) a.posts++;
        else map.set(p.author, { pubkey: p.author, posts: 1, last: p });
      }
      setAuthors([...map.values()].sort((a, b) => b.posts - a.posts));
    });
  }, []);
  const q = query.trim().toLowerCase();
  const list = (authors ?? []).filter(
    (a) =>
      a.pubkey !== social.me &&
      (!q || name(a.pubkey).toLowerCase().includes(q)),
  );
  if (authors === null)
    return <div className="loading-line" aria-label="Cargando" />;
  if (!list.length)
    return (
      <StateBox icon="travel_explore" title="No hay nadie nuevo por ahora" />
    );
  return (
    <>
      {list.map((a) => {
        const p = social.profiles[a.pubkey];
        const following = social.following.includes(a.pubkey);
        return (
          <div className="user-result" key={a.pubkey}>
            <Avatar src={p?.picture ?? null} name={p?.name ?? null} size={44} />
            <span className="grow" style={{ minWidth: 0 }}>
              <b style={{ fontWeight: 500, display: "block" }}>
                {name(a.pubkey)}
              </b>
              <small className="muted">
                {p?.about
                  ? p.about.slice(0, 90)
                  : `${a.posts} ${a.posts === 1 ? "publicación" : "publicaciones"} · ${timeAgo(a.last.createdAt * 1000)}`}
              </small>
            </span>
            {social.linked && (
              <>
                <button
                  className="iconbtn"
                  onClick={() => onChat(a.pubkey)}
                  aria-label={`Escribir a ${name(a.pubkey)}`}
                >
                  <Icon name="chat" />
                </button>
                <button
                  className={`btn ${following ? "outlined" : "filled"}`}
                  onClick={() =>
                    void window.dezzy.social.follow(a.pubkey, !following)
                  }
                >
                  {following ? "Siguiendo" : "Seguir"}
                </button>
              </>
            )}
          </div>
        );
      })}
    </>
  );
}

function Chats({
  social,
  name,
  open,
  onOpen,
}: {
  social: SocialState;
  name(pk: string): string;
  open: string | null;
  onOpen(pk: string | null): void;
}) {
  if (!social.linked)
    return (
      <StateBox
        icon="lock"
        title="Tus chats están cifrados de extremo a extremo"
      >
        Vincula tu red social desde el móvil para leerlos y escribir aquí.
      </StateBox>
    );
  const withConv = new Set(social.conversations.map((c) => c.peer));
  const others = social.following.filter((pk) => !withConv.has(pk));
  return (
    <div className="chat-view">
      <div>
        {social.conversations.map((c) => (
          <ChatRow
            key={c.peer}
            pk={c.peer}
            social={social}
            name={name}
            subtitle={c.last.fromMe ? `Tú: ${c.last.text}` : c.last.text}
            unread={c.unread}
            on={open === c.peer}
            onClick={() => onOpen(c.peer)}
          />
        ))}
        {others.length > 0 && (
          <h6
            className="muted"
            style={{ fontSize: 12, margin: "12px 4px 4px" }}
          >
            A quién sigues
          </h6>
        )}
        {others.map((pk) => (
          <ChatRow
            key={pk}
            pk={pk}
            social={social}
            name={name}
            subtitle="Empieza a hablar"
            unread={0}
            on={open === pk}
            onClick={() => onOpen(pk)}
          />
        ))}
        {social.conversations.length === 0 && others.length === 0 && (
          <p className="muted">Sigue a alguien para empezar a chatear.</p>
        )}
      </div>
      {open ? (
        <ChatPane peer={open} social={social} name={name} />
      ) : (
        <StateBox icon="forum" title="Elige un chat" />
      )}
    </div>
  );
}

function ChatRow({
  pk,
  social,
  name,
  subtitle,
  unread,
  on,
  onClick,
}: {
  pk: string;
  social: SocialState;
  name(pk: string): string;
  subtitle: string;
  unread: number;
  on?: boolean;
  onClick(): void;
}) {
  const p = social.profiles[pk];
  return (
    <button className={`chatrow${on ? " on" : ""}`} onClick={onClick}>
      <Avatar src={p?.picture ?? null} name={p?.name ?? null} size={36} />
      <span className="t">
        <b>{name(pk)}</b>
        <small>{subtitle}</small>
      </span>
      {unread > 0 && (
        <span className="unread" aria-label={`${unread} sin leer`}>
          {unread}
        </span>
      )}
    </button>
  );
}

function ChatPane({
  peer,
  social,
  name,
}: {
  peer: string;
  social: SocialState;
  name(pk: string): string;
}) {
  const playing = usePlayer((s) => currentTrack(s));
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const last = social.conversations.find((c) => c.peer === peer)?.last.id;

  useEffect(() => {
    void window.dezzy.social.messages(peer).then(setMessages);
    window.dezzy.social.markRead(peer);
  }, [peer, last]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const send = (track: Track | null) => {
    const t = text.trim();
    if (!t && !track) return;
    setText("");
    setFailed(false);
    void window.dezzy.social.send(peer, t, track).then((ok) => setFailed(!ok));
  };

  return (
    <section
      className="surface chat-pane"
      aria-label={`Chat con ${name(peer)}`}
    >
      <div className="sec-head" style={{ margin: 0 }}>
        <Avatar
          src={social.profiles[peer]?.picture ?? null}
          name={social.profiles[peer]?.name ?? null}
          size={36}
        />
        <b className="grow" style={{ fontWeight: 500 }}>
          {name(peer)}
        </b>
        <span className="e2e">
          <Icon name="lock" size={16} /> Cifrado de extremo a extremo
        </span>
      </div>
      <div className="msgs">
        {messages.length === 0 && (
          <p className="muted">No hay mensajes todavía.</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg${m.fromMe ? " me" : ""}`}>
            {m.text}
            {m.track && <SongCard track={m.track} />}
          </div>
        ))}
        <div ref={end} />
      </div>
      {failed && (
        <p className="error-text" role="alert">
          No se ha podido enviar. Prueba otra vez.
        </p>
      )}
      <div className="chatin">
        <input
          value={text}
          maxLength={5000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send(null)}
          placeholder="Escribe un mensaje…"
          aria-label="Mensaje"
        />
        {playing && (
          <button
            className="iconbtn"
            onClick={() => send(playing)}
            aria-label={`Enviar «${playing.title}»`}
            title="Enviar lo que suena"
          >
            <Icon name="music_note" />
          </button>
        )}
        <button
          className="iconbtn"
          onClick={() => send(null)}
          disabled={!text.trim()}
          aria-label="Enviar"
        >
          <Icon name="send" />
        </button>
      </div>
    </section>
  );
}

function Rail({
  social,
  name,
  onChat,
}: {
  social: SocialState;
  name(pk: string): string;
  onChat(pk: string): void;
}) {
  const playRadio = usePlayer((s) => s.playRadio);
  const [live, setLive] = useState<Listening[]>([]);
  useEffect(() => {
    if (!social.linked) return;
    const load = () => void window.dezzy.social.listening().then(setLive);
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, [social.linked, social.following.length]);

  const following = new Set(social.following);
  // Mensajes de gente a la que no sigues: llegan como solicitudes.
  const requests = social.conversations.filter(
    (c) => !following.has(c.peer) && !c.last.fromMe,
  );
  const chats = social.conversations
    .filter((c) => following.has(c.peer) || c.last.fromMe)
    .slice(0, 5);

  return (
    <aside className="surface rail" aria-label="Actividad">
      <h6>Escuchando ahora</h6>
      {!social.linked && (
        <p className="muted" style={{ fontSize: 13 }}>
          Vincula tu red social para ver qué escuchan tus amigos.
        </p>
      )}
      {social.linked && live.length === 0 && (
        <p className="muted" style={{ fontSize: 13 }}>
          Nadie de quien sigues está escuchando ahora.
        </p>
      )}
      {live.map((l) => (
        <div className="live" key={l.pubkey}>
          <span className="av">
            <Avatar
              src={social.profiles[l.pubkey]?.picture ?? null}
              name={social.profiles[l.pubkey]?.name ?? null}
              size={40}
            />
          </span>
          <span className="t">
            <b>{name(l.pubkey)}</b>
            <small>
              <Icon name="graphic_eq" size={14} />{" "}
              {l.track ? `${l.track.title} · ${l.track.artists}` : l.status}
            </small>
          </span>
          {l.track && (
            <button
              className="iconbtn"
              onClick={() => l.track && playRadio(l.track)}
              aria-label={`Escuchar lo mismo que ${name(l.pubkey)}`}
              title="Escuchar lo mismo"
            >
              <Icon name="headphones" />
            </button>
          )}
        </div>
      ))}

      {requests.length > 0 && (
        <>
          <h6>Solicitudes</h6>
          {requests.map((c) => (
            <ChatRow
              key={c.peer}
              pk={c.peer}
              social={social}
              name={name}
              subtitle={c.last.text}
              unread={c.unread}
              onClick={() => onChat(c.peer)}
            />
          ))}
        </>
      )}

      <h6>Chats</h6>
      {chats.length === 0 && (
        <p className="muted" style={{ fontSize: 13 }}>
          Sin conversaciones todavía.
        </p>
      )}
      {chats.map((c) => (
        <ChatRow
          key={c.peer}
          pk={c.peer}
          social={social}
          name={name}
          subtitle={c.last.fromMe ? `Tú: ${c.last.text}` : c.last.text}
          unread={c.unread}
          onClick={() => onChat(c.peer)}
        />
      ))}
      <span className="e2e">
        <Icon name="lock" size={16} /> Cifrado de extremo a extremo
      </span>
    </aside>
  );
}

// ── Perfil (banner A) ──────────────────────────────────────────────────────────

type ProfileTab = "posts" | "listening" | "tastes";
const PROFILE_TABS: { id: ProfileTab; label: string }[] = [
  { id: "posts", label: "Publicaciones" },
  { id: "listening", label: "Escuchando" },
  { id: "tastes", label: "Gustos" },
];

function ProfileView({
  pubkey,
  social,
  name,
  onBack,
  onChat,
}: {
  pubkey: string;
  social: SocialState;
  name(pk: string): string;
  onBack(): void;
  onChat(pk: string): void;
}) {
  const user = social.profiles[pubkey];
  const isMe = pubkey === social.me;
  const following = social.following.includes(pubkey);
  const playRadio = usePlayer((s) => s.playRadio);
  const playing = usePlayer((s) => currentTrack(s));
  const [tab, setTab] = useState<ProfileTab>("posts");
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<ProfileStats | null>(null);
  const [live, setLive] = useState<Listening | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    setPosts(null);
    setError(null);
    let alive = true;
    void window.dezzy.social.feed("discover", undefined, pubkey).then((r) => {
      if (!alive) return;
      if (r.ok) setPosts(r.posts);
      else setError(r.message);
    });
    return () => {
      alive = false;
    };
  }, [pubkey]);
  useEffect(load, [load]);

  useEffect(() => {
    let alive = true;
    void window.dezzy.social.stats(pubkey).then((s) => alive && setStats(s));
    return () => {
      alive = false;
    };
  }, [pubkey, following]);

  useEffect(() => {
    if (tab !== "listening" || isMe) return;
    let alive = true;
    void window.dezzy.social
      .listening()
      .then(
        (list) =>
          alive && setLive(list.find((l) => l.pubkey === pubkey) ?? null),
      );
    return () => {
      alive = false;
    };
  }, [tab, pubkey, isMe]);

  // Gustos: artistas que más comparte, con una canción suya para empezar una radio.
  const tastes = useMemo(() => {
    const byArtist = new Map<string, { count: number; track: Track }>();
    for (const p of posts ?? []) {
      if (!p.track) continue;
      const artist = p.track.artists.split(/,|&| feat\.? | ft\.? /i)[0]?.trim();
      if (!artist) continue;
      const e = byArtist.get(artist) ?? { count: 0, track: p.track };
      e.count++;
      byArtist.set(artist, e);
    }
    return [...byArtist.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 16);
  }, [posts]);

  const share = () => {
    void navigator.clipboard
      .writeText(`nostr:${nip19.npubEncode(pubkey)}`)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      });
  };

  const count = (n: number | undefined): string =>
    n === undefined
      ? "–"
      : n >= 1000
        ? `${(n / 1000).toFixed(1).replace(".0", "")} mil`
        : String(n);
  const listeningTrack = isMe ? playing : (live?.track ?? null);

  return (
    <section className="prof" aria-label={`Perfil de ${name(pubkey)}`}>
      <div className="prof-cover">
        <BannerArt
          banner={user?.banner ?? null}
          video={user?.bannerVideo ?? null}
        />
        <button
          className="pcover-btn back"
          onClick={onBack}
          aria-label="Volver a Social"
          title="Volver"
        >
          <Icon name="arrow_back" />
        </button>
        <div className="cover-tools">
          {user?.bannerVideo && (
            <span className="cover-tag">
              <Icon name="motion_photos_on" size={16} /> Video en bucle
            </span>
          )}
          {isMe && social.linked && (
            <button className="pcover-btn" onClick={() => setEditing(true)}>
              <Icon name="wallpaper" size={18} /> Portada
            </button>
          )}
        </div>
      </div>

      <div className="prof-head">
        <span className="ring">
          <Avatar
            src={user?.picture ?? null}
            name={user?.name ?? null}
            size={140}
          />
        </span>
        <h1>{name(pubkey)}</h1>
        {user?.about && <p className="about">{user.about}</p>}
        <div className="pstats">
          <span>
            <b>{posts ? (posts.length >= 30 ? "30+" : posts.length) : "–"}</b>
            <small>Publicaciones</small>
          </span>
          <span>
            <b>{count(stats?.followers)}</b>
            <small>Seguidores</small>
          </span>
          <span>
            <b>{count(stats?.following)}</b>
            <small>Siguiendo</small>
          </span>
        </div>
        <div className="pacts">
          {isMe ? (
            <button
              className="btn tonal"
              onClick={() => setEditing(true)}
              disabled={!social.linked}
            >
              <Icon name="edit" /> Editar portada
            </button>
          ) : (
            <>
              <button
                className={`btn ${following ? "tonal" : "filled"}`}
                disabled={!social.linked}
                onClick={() =>
                  void window.dezzy.social.follow(pubkey, !following)
                }
              >
                {following ? "Siguiendo" : "Seguir"}
              </button>
              <button
                className="btn tonal"
                disabled={!social.linked}
                onClick={() => onChat(pubkey)}
              >
                <Icon name="chat" /> Mensaje
              </button>
            </>
          )}
          <button
            className="iconbtn"
            onClick={share}
            aria-label="Copiar el enlace del perfil"
            title={copied ? "Copiado" : "Copiar el enlace del perfil"}
          >
            <Icon name={copied ? "check" : "share"} />
          </button>
        </div>
      </div>

      <div className="prof-body">
        <Tabs<ProfileTab>
          tabs={PROFILE_TABS}
          value={tab}
          onChange={setTab}
          label="Perfil"
        />

        {tab === "posts" && (
          <>
            {posts === null && !error && (
              <div className="loading-line" aria-label="Cargando" />
            )}
            {error && (
              <StateBox
                icon="cloud_off"
                title="No he podido cargar las publicaciones"
                action={
                  <button className="btn tonal" onClick={load}>
                    Reintentar
                  </button>
                }
              >
                {error}
              </StateBox>
            )}
            {posts?.length === 0 && (
              <StateBox
                icon="forum"
                title={
                  isMe
                    ? "Aún no has publicado nada"
                    : "Todavía no ha publicado nada"
                }
              />
            )}
            {posts?.map((p) => (
              <Post key={p.id} post={p} social={social} name={name} />
            ))}
          </>
        )}

        {tab === "listening" &&
          (listeningTrack ? (
            <SongCard track={listeningTrack} />
          ) : live === undefined && !isMe ? (
            <div className="loading-line" aria-label="Cargando" />
          ) : (
            <StateBox
              icon="graphic_eq"
              title={
                isMe
                  ? "No estás escuchando nada ahora"
                  : "No está escuchando nada ahora"
              }
            >
              {!isMe && !following
                ? "Sólo se ve lo que escucha la gente a la que sigues."
                : undefined}
            </StateBox>
          ))}

        {tab === "tastes" &&
          (posts === null ? (
            <div className="loading-line" aria-label="Cargando" />
          ) : tastes.length === 0 ? (
            <StateBox icon="interests" title="Aún no hay gustos que mostrar">
              Salen de las canciones que comparte.
            </StateBox>
          ) : (
            <div className="tastes">
              {tastes.map(([artist, e]) => (
                <button
                  key={artist}
                  className="chip"
                  onClick={() => playRadio(e.track)}
                  title={`Radio a partir de ${e.track.title}`}
                >
                  <Icon name="radio" size={16} /> {artist}
                  {e.count > 1 && <small>{e.count}</small>}
                </button>
              ))}
            </div>
          ))}
      </div>

      {editing && (
        <CoverSheet
          banner={user?.banner ?? null}
          video={user?.bannerVideo ?? null}
          onClose={() => setEditing(false)}
        />
      )}
    </section>
  );
}
