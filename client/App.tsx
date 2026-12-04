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

function PageFallback() {
  return <div className="mx-auto my-16 h-64 max-w-5xl animate-pulse rounded-3xl bg-secondary" aria-busy />;
}

const s = (el: ReactNode) => <Suspense fallback={<PageFallback />}>{el}</Suspense>;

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
        <Route path="/blog/:slug" element={s(<BlogPost />)} />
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
      <Route path="/cuenta" element={s(<CuentaShell />)}>
        <Route index element={s(<CuentaResumen />)} />
        <Route path="pedidos" element={s(<CuentaPedidos />)} />
        <Route path="sesiones" element={s(<CuentaSesiones />)} />
        <Route path="perfil" element={s(<CuentaPerfil />)} />
      </Route>

      <Route path="/admin/entrar" element={s(<Entrar actor="admin" />)} />
      <Route path="/admin" element={s(<AdminShell />)}>
        <Route index element={s(<AdminArea area="dashboard"><AdminDashboard /></AdminArea>)} />
        <Route path="pedidos" element={s(<AdminArea area="orders"><AdminPedidos /></AdminArea>)} />
        <Route path="pedidos/:id" element={s(<AdminArea area="orders"><AdminPedidoDetalle /></AdminArea>)} />
        <Route path="citas" element={s(<AdminArea area="agenda"><AdminCitas /></AdminArea>)} />
        <Route path="disponibilidad" element={s(<AdminArea area="agenda"><AdminDisponibilidad /></AdminArea>)} />
        <Route path="contactos" element={s(<AdminArea area="leads"><AdminContactos /></AdminArea>)} />
        <Route path="mensajes" element={s(<AdminArea area="messages"><AdminMensajes /></AdminArea>)} />
        <Route path="blog" element={s(<AdminArea area="blog"><AdminBlog /></AdminArea>)} />
        <Route path="blog/:id" element={s(<AdminArea area="blog"><AdminBlogEditor /></AdminArea>)} />
        <Route path="testimonios" element={s(<AdminArea area="testimonials"><AdminTestimonios /></AdminArea>)} />
        <Route path="precios" element={s(<AdminArea area="prices"><AdminPrecios /></AdminArea>)} />
        <Route path="cupones" element={s(<AdminArea area="coupons"><AdminCupones /></AdminArea>)} />
        <Route path="ajustes" element={s(<AdminArea area="settings"><AdminAjustes /></AdminArea>)} />
        <Route path="equipo" element={s(<AdminArea area="team"><AdminEquipo /></AdminArea>)} />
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
