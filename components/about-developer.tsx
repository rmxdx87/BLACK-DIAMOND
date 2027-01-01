"use client"

import Image from "next/image"
import Link from "next/link"
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { ArrowLeft, ArrowUpRight, Gem } from "lucide-react"

export function AboutDeveloper() {
  const sectionRef = useRef<HTMLElement>(null)
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    document.body.classList.add("about-developer-page")
    return () => document.body.classList.remove("about-developer-page")
  }, [])

  useEffect(() => {
    const section = sectionRef.current
    if (!section) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        setIsVisible(true)
        observer.unobserve(section)
      },
      { threshold: 0.14 },
    )

    observer.observe(section)
    return () => observer.disconnect()
  }, [])

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType !== "mouse" || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return

    const bounds = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty("--about-pointer-x", `${event.clientX - bounds.left}px`)
    event.currentTarget.style.setProperty("--about-pointer-y", `${event.clientY - bounds.top}px`)
  }

  const resetPointerGlow = (event: ReactPointerEvent<HTMLElement>) => {
    event.currentTarget.style.setProperty("--about-pointer-x", "50%")
    event.currentTarget.style.setProperty("--about-pointer-y", "45%")
  }

  return (
    <main
      ref={sectionRef}
      className={`about-developer${isVisible ? " about-developer--visible" : ""}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetPointerGlow}
    >
      <div className="about-developer__particles" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>

      <div className="about-developer__inner">
        <div className="about-developer__portrait-column">
          <div className="about-developer__portrait-orbit about-developer__portrait-orbit--outer" aria-hidden="true" />
          <div className="about-developer__portrait-orbit about-developer__portrait-orbit--inner" aria-hidden="true" />
          <figure className="about-developer__portrait">
            <Image
              src="/images/himanshu-goswami-portrait.png"
              alt="Himanshu Goswami in BLACK DIAMOND portrait artwork."
              width={600}
              height={700}
              loading="eager"
            />
            <figcaption className="about-developer__portrait-caption">
              <span className="about-developer__status-dot" />
              BLACK DIAMOND · DEVELOPER
            </figcaption>
          </figure>
          <div className="about-developer__portrait-mark" aria-hidden="true"><Gem /></div>
        </div>

        <div className="about-developer__copy">
          <p className="about-developer__eyebrow">
            <span />
            ABOUT THE DEVELOPER
          </p>
          <h1 className="about-developer__headline">
            THE MIND
            <br />
            BEHIND
            <br />
            <span>BLACK DIAMOND</span>
          </h1>
          <p className="about-developer__name">Himanshu Goswami</p>
          <p className="about-developer__intro">
            Hey, I&apos;m Himanshu — a technology enthusiast, digital creator and aspiring developer passionate about
            building meaningful digital experiences.
          </p>
          <p className="about-developer__description">
            I enjoy exploring technology, designing digital products and turning ambitious ideas into real-world
            projects. BLACK DIAMOND represents my vision of combining creativity, technology and continuous innovation.
          </p>

          <div className="about-developer__tagline" aria-label="Dream. Build. Innovate.">
            <span>DREAM.</span>
            <i aria-hidden="true" />
            <span>BUILD.</span>
            <i aria-hidden="true" />
            <span>INNOVATE.</span>
          </div>

          <div className="about-developer__signature">
            <Gem size={18} aria-hidden="true" />
            <span>CRAFTED WITH VISION BY HIMANSHU GOSWAMI</span>
          </div>

          <div className="about-developer__actions">
            <Link href="/" className="about-developer__back">
              <ArrowLeft size={16} aria-hidden="true" />
              Back to BLACK DIAMOND
            </Link>
            <span className="about-developer__brand">BLACK DIAMOND</span>
            <ArrowUpRight className="about-developer__action-mark" size={17} aria-hidden="true" />
          </div>
        </div>
      </div>
    </main>
  )
}
