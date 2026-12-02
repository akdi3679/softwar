mport { redirect } from 'next/navigation';

export default function Home() {
  redirect('/login');
}