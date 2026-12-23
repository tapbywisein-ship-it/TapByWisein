import { Navigate } from 'react-router-dom';
import { useAppStore } from '@/store/appStore';
import Nav from '../components/landing/premium/Nav';
import Hero from '../components/landing/premium/Hero';
import Footer from '../components/landing/premium/Footer';
import '../styles/landing-premium.css';

const HOME_BY_ROLE: Record<string, string> = {
  attendee: '/dashboard',
  organizer: '/organizer/dashboard',
  admin: '/admin/dashboard',
};

const LandingPage = () => {
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const role = useAppStore((s) => s.user?.role);

  if (isAuthenticated) {
    return <Navigate to={HOME_BY_ROLE[role ?? 'attendee'] ?? '/dashboard'} replace />;
  }

  return (
    <div className="lp min-h-screen">
      <Nav />
      <main>
        <Hero />
      </main>
      <Footer />
    </div>
  );
};

export default LandingPage;
