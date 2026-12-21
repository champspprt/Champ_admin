'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { type Product, type Category, type Brand } from '@/types'
import { toast } from 'sonner'
import Image from '@/components/CatalogImage'
import Link from 'next/link'
import { Check, ChevronDown, ImageIcon } from 'lucide-react'
import ImageUploader from './ImageUploader'

// Zod validation schema
const productSchema = z.object({
  title: z.string().trim().min(1, 'Enter a product name'),
  slug: z.string().regex(/^[a-z0-9_-]*$/, 'Slug must be lower-case alphanumeric (kebab-case)'),
  description: z.string().optional().nullable(),
  price: z.number().min(0, 'Price must be positive'),
  category_id: z.string(),
  brand_id: z.string(),
  condition: z.enum(['new', 'excellent', 'good', 'fair']),
  size: z.string().trim(),
  color: z.string().trim(),
  status: z.enum(['draft', 'available', 'reserved', 'sold', 'archived'])
}).refine(data => data.status === 'draft' || !!data.size, {path:['size'], message:'Size is required'})

type ProductFormData = z.infer<typeof productSchema>

interface ProductFormProps {
  initialData?: Product | null
  categories: Category[]
  brands: Brand[]
}

export default function ProductForm({
  initialData,
  categories,
  brands
}: ProductFormProps) {
  const router = useRouter()
  const currencySymbol = process.env.NEXT_PUBLIC_CURRENCY_SYMBOL || '₹'
  const [uploading,setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [images, setImages] = useState<Array<{url:string; r2_key:string; sort_order:number; is_primary:boolean}>>(
    initialData?.images?.slice().sort((a,b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order-b.sort_order).map((img) => ({
      url: img.url,
      r2_key: img.r2_key,
      sort_order: img.sort_order,
      is_primary: img.is_primary
    })) || []
  )

  const [categoriesList, setCategoriesList] = useState<Category[]>(categories)
  const [brandsList, setBrandsList] = useState<Brand[]>(brands)
  
  const [newCatName, setNewCatName] = useState('')
  const [newCatDesc, setNewCatDesc] = useState('')
  const [showAddCat, setShowAddCat] = useState(false)
  const [savingCat, setSavingCat] = useState(false)

  const [newBrandName, setNewBrandName] = useState('')
  const [showAddBrand, setShowAddBrand] = useState(false)
  const [savingBrand, setSavingBrand] = useState(false)

  const handleAddCategory = async () => {
    if (!newCatName.trim()) {
      toast.error('Category name is required')
      return
    }
    setSavingCat(true)
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newCatName.trim(), description: newCatDesc.trim() })
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || 'Failed to create category')
      }
      const newCategory = await res.json()
      setCategoriesList((prev) => [...prev, newCategory].sort((a, b) => a.name.localeCompare(b.name)))
      setValue('category_id', newCategory.id, { shouldValidate: true })
      toast.success(`Category "${newCategory.name}" added`)
      setNewCatName('')
      setNewCatDesc('')
      setShowAddCat(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setSavingCat(false)
    }
  }

  const handleAddBrand = async () => {
    if (!newBrandName.trim()) {
      toast.error('Brand name is required')
      return
    }
    setSavingBrand(true)
    try {
      const res = await fetch('/api/admin/brands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newBrandName.trim() })
      })
      if (!res.ok) {
        const err = await res.json()
        throw new Error(err.error || 'Failed to create brand')
      }
      const newBrand = await res.json()
      setBrandsList((prev) => [...prev, newBrand].sort((a, b) => a.name.localeCompare(b.name)))
      setValue('brand_id', newBrand.id, { shouldValidate: true })
      toast.success(`Brand "${newBrand.name}" added`)
      setNewBrandName('')
      setShowAddBrand(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setSavingBrand(false)
    }
  }

  const {
    register,
    handleSubmit,
    setValue,
    watch,

    formState: { errors }
  } = useForm<ProductFormData>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      title: initialData?.title || '',
      slug: initialData?.slug || '',
      description: initialData?.description || '',
      price: initialData?.price,
      category_id: initialData?.category_id || '',
      brand_id: initialData?.brand_id || '',
      condition: initialData?.condition || 'good',
      size: initialData?.size || '',
      color: initialData?.color || '',
      status: initialData?.status || 'available'
    }
  })

  const watchedTitle = watch('title')
  const selectedSize = watch('size')
  const price = watch('price')
  const status = watch('status')
  const condition = watch('condition')

  const onSubmit = async (data: ProductFormData) => {
    if (uploading || submitting) return
    if (data.status !== 'draft' && images.length === 0) {
      toast.error('Please upload at least one image before launching')
      return
    }

    setSubmitting(true)
    const url = initialData ? `/api/admin/products/${initialData.id}` : '/api/admin/products'
    const method = initialData ? 'PATCH' : 'POST'

    const base = data.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'piece'
    const payload = {
      ...data,
      slug: data.slug || initialData?.slug || base + '-' + crypto.randomUUID().slice(0,8),
      size: data.size.toUpperCase(),
      color: data.color || null,
      brand_id: data.brand_id || null,
      category_id: data.category_id || null,
      images: images.map((img, i) => ({
        ...img,
        sort_order: i,
        is_primary: i === 0
      }))
    }

    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })

      if (!res.ok) {
        const errData = await res.json()
        throw new Error(errData.error || 'Failed to save product')
      }

      toast.success(initialData ? 'Product updated successfully' : 'Product created successfully')
      router.push('/admin/products')
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="product-editor">
      <div className="min-w-0 space-y-5">
        {initialData?.slug.startsWith('catalog-') && initialData.status === 'draft' && (
          <aside className="rounded-xl border p-4 text-sm">
            Catalog draft · Check name, size, brand, category, photos and description.
            Missing prices default to ₹999 and missing conditions to Good.
            {status !== 'draft' && <label><input required type="checkbox"/> I checked the price and product details.</label>}
          </aside>
        )}
        <ImageUploader privateCatalog={initialData?.slug.startsWith('catalog-')} images={images} onChange={setImages} onBusy={setUploading} />
        <label>Product name
          <input required {...register('title')} placeholder="e.g. PUMA Jacket" />
          {errors.title && <small>{errors.title.message}</small>}
        </label>
        <div className="grid grid-cols-2 gap-4">
          <label>Price ({currencySymbol})
            <input required type="number" min="0" step="0.01" inputMode="decimal" {...register('price',{valueAsNumber:true})} placeholder="299"/>
            {errors.price && <small>{errors.price.message}</small>}
          </label>
          <label>Size
            <input required={status !== 'draft'} {...register('size')} placeholder="S, 32, OS…" />
            {errors.size && <small>{errors.size.message}</small>}
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['XS','S','M','L','XL','XXL','OS'].map(size=>
            <button type="button" className="size-btn" key={size} aria-pressed={selectedSize.toUpperCase()===size}
              onClick={()=>setValue('size',size,{shouldValidate:true})}>{size}</button>)}
        </div>
        <details className="group border-y border-border" open={errors.slug ? true : undefined}>
          <summary className="flex items-center gap-3 py-4 text-sm font-bold">
            More details <span className="text-foreground/60 font-normal">Optional</span>
            <ChevronDown className="ml-auto group-open:rotate-180" size={18}/>
          </summary>
          <div className="space-y-5 pb-5">
          {/* Brand & Category Select fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Category */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-foreground/60">
                  Category
                </label>
                <button
                  type="button"
                  onClick={() => setShowAddCat(!showAddCat)}
                  className="text-[9px] font-bold uppercase tracking-widest text-foreground/50 hover:text-foreground transition-colors cursor-pointer min-h-[32px] flex items-center"
                >
                  {showAddCat ? 'Cancel' : '+ Add New'}
                </button>
              </div>
              <select
                {...register('category_id')}
                className="w-full bg-secondary/20 border border-border/25 px-3 py-2.5 text-sm sm:text-xs text-foreground outline-none focus:border-foreground/40 transition-all rounded-sm font-semibold cursor-pointer min-h-[42px] sm:min-h-[38px]"
              >
                <option value="" className="bg-background">No category</option>
                {categoriesList.map((c) => (
                  <option key={c.id} value={c.id} className="bg-background">{c.name}</option>
                ))}
              </select>
              {errors.category_id && (
                <span className="text-[10px] font-bold text-destructive uppercase tracking-wide">
                  {errors.category_id.message}
                </span>
              )}
              {showAddCat && (
                <div className="p-3 border border-border/25 rounded-sm bg-secondary/5 space-y-2 mt-2">
                  <input
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="Category Name"
                    className="w-full bg-secondary/20 border border-border/25 px-2 py-2 text-sm sm:text-xs text-foreground outline-none focus:border-foreground/40 transition-all rounded-sm"
                  />
                  <input
                    type="text"
                    value={newCatDesc}
                    onChange={(e) => setNewCatDesc(e.target.value)}
                    placeholder="Description (Optional)"
                    className="w-full bg-secondary/20 border border-border/25 px-2 py-2 text-sm sm:text-xs text-foreground outline-none focus:border-foreground/40 transition-all rounded-sm"
                  />
                  <button
                    type="button"
                    disabled={savingCat}
                    onClick={handleAddCategory}
                    className="w-full bg-foreground text-background text-[10px] font-bold uppercase tracking-widest py-2 rounded-sm hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer min-h-[38px]"
                  >
                    {savingCat ? 'Saving...' : 'Save Category'}
                  </button>
                </div>
              )}
            </div>

            {/* Brand */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-foreground/60">
                  Brand
                </label>
                <button
                  type="button"
                  onClick={() => setShowAddBrand(!showAddBrand)}
                  className="text-[9px] font-bold uppercase tracking-widest text-foreground/50 hover:text-foreground transition-colors cursor-pointer min-h-[32px] flex items-center"
                >
                  {showAddBrand ? 'Cancel' : '+ Add New'}
                </button>
              </div>
              <select
                {...register('brand_id')}
                className="w-full bg-secondary/20 border border-border/25 px-3 py-2.5 text-sm sm:text-xs text-foreground outline-none focus:border-foreground/40 transition-all rounded-sm font-semibold cursor-pointer min-h-[42px] sm:min-h-[38px]"
              >
                <option value="" className="bg-background">No brand</option>
                {brandsList.map((b) => (
                  <option key={b.id} value={b.id} className="bg-background">{b.name}</option>
                ))}
              </select>
              {errors.brand_id && (
                <span className="text-[10px] font-bold text-destructive uppercase tracking-wide">
                  {errors.brand_id.message}
                </span>
              )}
              {showAddBrand && (
                <div className="p-3 border border-border/25 rounded-sm bg-secondary/5 space-y-2 mt-2">
                  <input
                    type="text"
                    value={newBrandName}
                    onChange={(e) => setNewBrandName(e.target.value)}
                    placeholder="Brand Name"
                    className="w-full bg-secondary/20 border border-border/25 px-2 py-2 text-sm sm:text-xs text-foreground outline-none focus:border-foreground/40 transition-all rounded-sm"
                  />
                  <button
                    type="button"
                    disabled={savingBrand}
                    onClick={handleAddBrand}
                    className="w-full bg-foreground text-background text-[10px] font-bold uppercase tracking-widest py-2 rounded-sm hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer min-h-[38px]"
                  >
                    {savingBrand ? 'Saving...' : 'Save Brand'}
                  </button>
                </div>
              )}
            </div>
          </div>


            <div className="grid grid-cols-2 gap-4">
              <label>Colour<input {...register('color')} /></label>
              <label>Condition<select {...register('condition')}>
                {['new','excellent','good','fair'].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}
              </select></label>
            </div>
            <label>Status<select {...register('status')}>
              {['available','reserved','sold','draft','archived'].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}
            </select></label>
            <label>Description<textarea {...register('description')} rows={4}/></label>
            <label>URL slug<input readOnly={initialData?.slug.startsWith('catalog-')} {...register('slug')} placeholder="Generated automatically" />
              {errors.slug && <small>{errors.slug.message}</small>}
            </label>
          </div>
        </details>
        <p className="text-sm capitalize text-foreground/70">{status} · {condition} condition</p>
        <div className="flex items-center justify-end gap-5">
          <Link href="/admin/products" className="text-sm">Cancel</Link>
          <button disabled={uploading || submitting} className="inline-flex items-center justify-center gap-2 bg-foreground text-background rounded-lg px-6 py-3 font-semibold text-sm disabled:opacity-50">
            <Check size={18}/> {uploading ? 'Uploading…' : submitting ? 'Saving…' : 'Save product'}
          </button>
        </div>
      </div>
      <aside className="hidden lg:block sticky top-6 border border-border p-5 rounded-2xl space-y-3">
        <div className="text-xs uppercase tracking-widest font-semibold">Shop preview</div>
        <div className="relative aspect-[4/5] grid place-items-center bg-secondary rounded-xl overflow-hidden">
          {images[0] ? <Image src={images[0].url} alt="Cover preview" fill sizes="320px" className="object-cover"/> : <ImageIcon size={42} className="opacity-40"/>}
        </div>
        <div className="flex justify-between gap-2 font-bold">
          <span className="break-all">{watchedTitle || 'Product name'}</span>
          <span>{currencySymbol}{Number.isFinite(price) ? price : '—'}</span>
        </div>
        <p className="text-sm capitalize">Size {selectedSize.toUpperCase() || '—'} · {condition}</p>
      </aside>
    </form>
  )
}
