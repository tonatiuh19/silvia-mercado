import { PortalPageSkeleton, PortalShellSkeleton, SitePageSkeleton } from "./components/ui/Skeleton";
import PreviewBadge from "./components/PreviewBadge";
import AdminArea from "./pages/admin/AdminArea";
import { lazy, Suspense, type ReactNode } from "react";
import { Provider } from "react-redux";
import { HelmetProvider } from "react-helmet-async";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { store } from "@/store";
import SiteLayout from "@/components/site/SiteLayout";
import Index from "@/pages/Index";

// Everything but the home page is code-split (smaller first load on phones).
const SobreMi = lazy(() => import("@/pages/SobreMi"));
const Libro = lazy(() => import("@/pages/Libro"));
const LibroComprar = lazy(() => import("@/pages/LibroComprar"));
const Servicios = lazy(() => import("@/pages/Servicios"));
const Agendar = lazy(() => import("@/pages/Agendar"));
const Empresas = lazy(() => import("@/pages/Empresas"));
const Blog = lazy(() => import("@/pages/Blog"));
const BlogPost = lazy(() => import("@/pages/BlogPost"));
const BlogPreview = lazy(() => import("@/pages/BlogPreview"));
const Contacto = lazy(() => import("@/pages/Contacto"));
const CapituloGratis = lazy(() => import("@/pages/CapituloGratis"));
const Confirmacion = lazy(() => import("@/pages/Confirmacion"));
const GraciasCompra = lazy(() => import("@/pages/GraciasCompra"));
const Reserva = lazy(() => import("@/pages/Reserva"));
const Entrar = lazy(() => import("@/pages/Entrar"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const PrivacyPage = lazy(() => import("@/pages/Legal").then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import("@/pages/Legal").then((m) => ({ default: m.TermsPage })));
const RefundsPage = lazy(() => import("@/pages/Legal").then((m) => ({ default: m.RefundsPage })));

const CuentaShell = lazy(() => import("@/pages/cuenta/CuentaShell"));
const CuentaResumen = lazy(() => import("@/pages/cuenta/Resumen"));
const CuentaPedidos = lazy(() => import("@/pages/cuenta/Pedidos"));
const CuentaSesiones = lazy(() => import("@/pages/cuenta/Sesiones"));
const CuentaPerfil = lazy(() => import("@/pages/cuenta/Perfil"));

const AdminShell = lazy(() => import("@/pages/admin/AdminShell"));
const AdminDashboard = lazy(() => import("@/pages/admin/Dashboard"));
const AdminPedidos = lazy(() => import("@/pages/admin/Pedidos"));
const AdminPedidoDetalle = lazy(() => import("@/pages/admin/PedidoDetalle"));
const AdminCalendario = lazy(() => import("@/pages/admin/Calendario"));
const AdminLibros = lazy(() => import("@/pages/admin/Libros"));
const AdminLibroLector = lazy(() => import("@/pages/admin/Libros").then((m) => ({ default: m.AdminLibroLector })));
const CuentaLibros = lazy(() => import("@/pages/cuenta/Libros"));
const CuentaLector = lazy(() => import("@/pages/cuenta/Lector"));
const Acceso = lazy(() => import("@/pages/Acceso"));
const AdminCitas = lazy(() => import("@/pages/admin/Citas"));
const AdminDisponibilidad = lazy(() => import("@/pages/admin/Disponibilidad"));
const AdminContactos = lazy(() => import("@/pages/admin/Contactos"));
const AdminMensajes = lazy(() => import("@/pages/admin/Mensajes"));
const AdminBlog = lazy(() => import("@/pages/admin/Blog"));
const AdminBlogEditor = lazy(() => import("@/pages/admin/BlogEditor"));
const AdminTestimonios = lazy(() => import("@/pages/admin/Testimonios"));
const AdminPrecios = lazy(() => import("@/pages/admin/Precios"));
const AdminCupones = lazy(() => import("@/pages/admin/Cupones"));
const AdminAjustes = lazy(() => import("@/pages/admin/Ajustes"));
const AdminEquipo = lazy(() => import("@/pages/admin/Equipo"));

/** Route loading: each area gets a skeleton shaped like what's coming (site page / portal shell / portal page). */
const s = (el: ReactNode) => <Suspense fallback={<SitePageSkeleton />}>{el}</Suspense>;
const shell = (actor: "customer" | "admin", el: ReactNode) => <Suspense fallback={<PortalShellSkeleton actor={actor} />}>{el}</Suspense>;
const p = (el: ReactNode) => <Suspense fallback={<PortalPageSkeleton />}>{el}</Suspense>;

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<SiteLayout />}>
        <Route path="/" element={<Index />} />
        <Route path="/sobre-mi" element={s(<SobreMi />)} />
        <Route path="/libro" element={s(<Libro />)} />
        <Route path="/libro/comprar" element={s(<LibroComprar />)} />
        <Route path="/servicios" element={s(<Servicios />)} />
        <Route path="/agendar" element={s(<Agendar />)} />
        <Route path="/empresas" element={s(<Empresas />)} />
        <Route path="/blog" element={s(<Blog />)} />
        <Route path="/blog/tema/:tag" element={s(<Blog />)} />
        <Route path="/blog/:slug" element={s(<BlogPost />)} />
        <Route path="/vista-previa/:token" element={s(<BlogPreview />)} />
        <Route path="/contacto" element={s(<Contacto />)} />
        <Route path="/capitulo-gratis" element={s(<CapituloGratis />)} />
        <Route path="/confirmacion" element={s(<Confirmacion />)} />
        <Route path="/gracias/compra" element={s(<GraciasCompra />)} />
        <Route path="/reserva/:token" element={s(<Reserva />)} />
        <Route path="/aviso-de-privacidad" element={s(<PrivacyPage />)} />
        <Route path="/terminos" element={s(<TermsPage />)} />
        <Route path="/reembolsos" element={s(<RefundsPage />)} />
        {/* Old English routes from the previous site */}
        <Route path="/about" element={<Navigate to="/sobre-mi" replace />} />
        <Route path="/book" element={<Navigate to="/libro" replace />} />
        <Route path="/services" element={<Navigate to="/servicios" replace />} />
        <Route path="/booking" element={<Navigate to="/agendar" replace />} />
        <Route path="/contact" element={<Navigate to="/contacto" replace />} />
        <Route path="*" element={s(<NotFound />)} />
      </Route>

      <Route path="/entrar" element={s(<Entrar actor="customer" />)} />
      <Route path="/acceso/:token" element={s(<Acceso />)} />
      <Route path="/cuenta" element={shell("customer", <CuentaShell />)}>
        <Route index element={p(<CuentaResumen />)} />
        <Route path="pedidos" element={p(<CuentaPedidos />)} />
        <Route path="sesiones" element={p(<CuentaSesiones />)} />
        <Route path="libros" element={p(<CuentaLibros />)} />
        <Route path="libros/:slug" element={p(<CuentaLector />)} />
        <Route path="perfil" element={p(<CuentaPerfil />)} />
      </Route>

      <Route path="/admin/entrar" element={s(<Entrar actor="admin" />)} />
      <Route path="/admin" element={shell("admin", <AdminShell />)}>
        <Route index element={p(<AdminArea area="dashboard"><AdminDashboard /></AdminArea>)} />
        <Route path="pedidos" element={p(<AdminArea area="orders"><AdminPedidos /></AdminArea>)} />
        <Route path="pedidos/:id" element={p(<AdminArea area="orders"><AdminPedidoDetalle /></AdminArea>)} />
        <Route path="libros" element={p(<AdminArea area="books"><AdminLibros /></AdminArea>)} />
        <Route path="libros/:id/leer" element={p(<AdminArea area="books"><AdminLibroLector /></AdminArea>)} />
        <Route path="calendario" element={p(<AdminArea area="agenda"><AdminCalendario /></AdminArea>)} />
        <Route path="citas" element={p(<AdminArea area="agenda"><AdminCitas /></AdminArea>)} />
        <Route path="disponibilidad" element={p(<AdminArea area="agenda"><AdminDisponibilidad /></AdminArea>)} />
        <Route path="contactos" element={p(<AdminArea area="leads"><AdminContactos /></AdminArea>)} />
        <Route path="mensajes" element={p(<AdminArea area="messages"><AdminMensajes /></AdminArea>)} />
        <Route path="blog" element={p(<AdminArea area="blog"><AdminBlog /></AdminArea>)} />
        <Route path="blog/:id" element={p(<AdminArea area="blog"><AdminBlogEditor /></AdminArea>)} />
        <Route path="testimonios" element={p(<AdminArea area="testimonials"><AdminTestimonios /></AdminArea>)} />
        <Route path="precios" element={p(<AdminArea area="prices"><AdminPrecios /></AdminArea>)} />
        <Route path="cupones" element={p(<AdminArea area="coupons"><AdminCupones /></AdminArea>)} />
        <Route path="ajustes" element={p(<AdminArea area="settings"><AdminAjustes /></AdminArea>)} />
        <Route path="equipo" element={p(<AdminArea area="team"><AdminEquipo /></AdminArea>)} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <Provider store={store}>
      <HelmetProvider>
        <MotionConfig reducedMotion="user">
          <BrowserRouter>
            <AppRoutes />
            <PreviewBadge />
          </BrowserRouter>
        </MotionConfig>
      </HelmetProvider>
    </Provider>
  );
}
