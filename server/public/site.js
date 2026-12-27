/**
 * public/site.js — WAudience Marketing Site Interactive Logic
 * -----------------------------------------------------------
 * An initiative by RT Internet Services
 */

document.addEventListener('DOMContentLoaded', () => {
  'use strict';

  // 1. Sticky Header Blur Effect on Scroll
  const header = document.querySelector('.site-header');
  if (header) {
    window.addEventListener('scroll', () => {
      if (window.scrollY > 20) {
        header.classList.add('scrolled');
      } else {
        header.classList.remove('scrolled');
      }
    });
  }

  // 2. Mobile Menu Toggle
  const mobileBtn = document.querySelector('.mobile-menu-btn');
  const navLinks = document.querySelector('.nav-links');
  if (mobileBtn && navLinks) {
    mobileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isExpanded = navLinks.classList.toggle('mobile-open');
      mobileBtn.setAttribute('aria-expanded', isExpanded);
    });

    // Close mobile menu when clicking outside
    document.addEventListener('click', (e) => {
      if (!navLinks.contains(e.target) && !mobileBtn.contains(e.target)) {
        navLinks.classList.remove('mobile-open');
        mobileBtn.setAttribute('aria-expanded', 'false');
      }
    });

    // Close mobile menu when clicking any nav item
    navLinks.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        navLinks.classList.remove('mobile-open');
        mobileBtn.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // 3. FAQ Accordion Toggle
  const faqItems = document.querySelectorAll('.faq-item');
  faqItems.forEach((item) => {
    const questionBtn = item.querySelector('.faq-question');
    if (questionBtn) {
      questionBtn.addEventListener('click', () => {
        const isOpen = item.classList.contains('active');
        // Close other items
        faqItems.forEach((other) => other.classList.remove('active'));
        if (!isOpen) {
          item.classList.add('active');
        }
      });
    }
  });

  // 4. Contact Form Handler (if present)
  const contactForm = document.getElementById('siteContactForm');
  if (contactForm) {
    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = contactForm.querySelector('button[type="submit"]');
      const feedbackBox = document.getElementById('contactFeedback');

      const name = document.getElementById('contactName')?.value.trim();
      const email = document.getElementById('contactEmail')?.value.trim();
      const subject = document.getElementById('contactSubject')?.value.trim();
      const inquiryType = document.getElementById('contactType')?.value || 'General Support';
      const message = document.getElementById('contactMessage')?.value.trim();

      if (!name || !email || !message) {
        if (feedbackBox) {
          feedbackBox.className = 'contact-feedback-error';
          feedbackBox.textContent = 'Please fill in all required fields (Name, Email, and Message).';
          feedbackBox.style.display = 'block';
        }
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Sending Message...';
      }

      try {
        const res = await fetch('/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, subject, inquiryType, message })
        });
        const data = await res.json();

        if (data.ok) {
          contactForm.reset();
          if (feedbackBox) {
            feedbackBox.className = 'contact-feedback-success';
            feedbackBox.innerHTML = `<strong>Message Sent!</strong> ${data.message || 'Thank you for reaching out. We will get back to you shortly.'}`;
            feedbackBox.style.display = 'block';
          }
        } else {
          if (feedbackBox) {
            feedbackBox.className = 'contact-feedback-error';
            feedbackBox.textContent = data.error || 'Failed to submit message. Please try again.';
            feedbackBox.style.display = 'block';
          }
        }
      } catch (err) {
        if (feedbackBox) {
          feedbackBox.className = 'contact-feedback-error';
          feedbackBox.textContent = 'Network error. Please try again later.';
          feedbackBox.style.display = 'block';
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Send Message';
        }
      }
    });
  }

  // 5. Smooth Scroll for internal hash links
  document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener('click', function (e) {
      const targetId = this.getAttribute('href');
      if (targetId && targetId !== '#') {
        const targetElem = document.querySelector(targetId);
        if (targetElem) {
          e.preventDefault();
          targetElem.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });
  });
});
