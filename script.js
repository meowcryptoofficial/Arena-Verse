
const menuToggle = document.getElementById('menuToggle');
const nav = document.getElementById('nav');

// Mobile navigation menu

menuToggle.addEventListener('click', () => {

  const isOpen = nav.classList.toggle('open');

  menuToggle.setAttribute(
    'aria-expanded',
    String(isOpen)
  );

});

// Close menu after selecting a link

nav.querySelectorAll('a').forEach(link => {

  link.addEventListener('click', () => {

    nav.classList.remove('open');

    menuToggle.setAttribute(
      'aria-expanded',
      'false'
    );

  });

});

// Automatic copyright year

document.getElementById('year').textContent =
  new Date().getFullYear();
