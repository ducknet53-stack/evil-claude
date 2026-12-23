const IMGBB_API_KEY = "fdd6f60012ca66c050ec9501ca1565c0";

export async function uploadImage(file) {
  const formData = new FormData();
  formData.append("image", file);

  const res = await fetch(`https://api.imgbb.com/1/upload?key=${IMGBB_API_KEY}`, {
    method: "POST",
    body: formData
  });
  const data = await res.json();
  if (!data.success) throw new Error("resim yüklenemedi");
  return data.data.url;
}
