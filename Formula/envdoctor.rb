class Envdoctor < Formula
  desc "Scan a project's environment configuration from a native Mac app or Terminal"
  homepage "https://github.com/moshekhorshidi/jimi"
  url "https://github.com/moshekhorshidi/jimi.git",
      revision: "ebe3b4f72010cdd1e743795a8a0c6555a8405ac8"
  version "0.2.1"
  license "MIT"

  depends_on macos: :ventura

  def install
    system "scripts/build-macos"
    prefix.install "build/macos/EnvDoctor.app"
    bin.write_exec_script prefix/"EnvDoctor.app/Contents/Resources/envdoctor"
  end

  def caveats
    <<~EOS
      Start Docker Desktop or your local Docker engine before scanning.
      Open the project picker with 'envdoctor app'.
      Run 'envdoctor scan' in any JavaScript or TypeScript project.
    EOS
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/envdoctor --version").strip
    assert_match "envdoctor scan", shell_output("#{bin}/envdoctor --help")
    system "/usr/bin/codesign", "--verify", "--strict", prefix/"EnvDoctor.app"
  end
end
